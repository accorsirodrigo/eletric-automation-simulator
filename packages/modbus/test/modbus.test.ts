import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';
import {
  MemoryDataModel,
  SimulationModbusModel,
  applyForwardedWrite,
  buildModbusLayout,
  regsToFloat32,
  type BridgeToBrowser,
  type ModbusDataModel,
} from '../src';
import { ModbusBridge, ModbusTcpServer, normalizeOrigin } from '../src/node';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = () => createRegistryFromDir(join(root, 'components'));
const example = (name: string) => loadProjectFile(join(root, 'examples', `${name}.project.json`));

/** Cliente Modbus TCP mínimo, só para teste. */
class TestClient {
  private tid = 0;
  private buf = Buffer.alloc(0);
  private waiters: ((b: Buffer) => void)[] = [];
  constructor(private readonly socket: Socket) {
    socket.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      while (this.buf.length >= 6 && this.buf.length >= 6 + this.buf.readUInt16BE(4)) {
        const len = 6 + this.buf.readUInt16BE(4);
        const frame = this.buf.subarray(0, len);
        this.buf = this.buf.subarray(len);
        this.waiters.shift()?.(frame);
      }
    });
  }
  static async open(port: number) {
    const s = connect(port, '127.0.0.1');
    await new Promise<void>((r) => s.once('connect', () => r()));
    return new TestClient(s);
  }
  async request(pdu: number[], unitId = 1): Promise<number[]> {
    const tid = ++this.tid;
    const head = Buffer.alloc(7);
    head.writeUInt16BE(tid, 0);
    head.writeUInt16BE(0, 2);
    head.writeUInt16BE(pdu.length + 1, 4);
    head.writeUInt8(unitId, 6);
    const p = new Promise<Buffer>((r) => this.waiters.push(r));
    this.socket.write(Buffer.concat([head, Buffer.from(pdu)]));
    const res = await p;
    expect(res.readUInt16BE(0)).toBe(tid);
    expect(res.readUInt8(6)).toBe(unitId);
    return [...res.subarray(7)];
  }
  /** FC03/04 → valores de 16 bits */
  async regs(fc: 3 | 4, addr: number, qty: number, unit = 1) {
    const r = await this.request([fc, ...u16(addr), ...u16(qty)], unit);
    if (r[0]! & 0x80) return r;
    return Array.from({ length: qty }, (_, i) => (r[2 + i * 2]! << 8) | r[3 + i * 2]!);
  }
  close() {
    this.socket.destroy();
  }
}

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanup.reverse()) await c();
  cleanup = [];
});

async function serve(model: ModbusDataModel) {
  const server = new ModbusTcpServer(model, { port: 0 });
  const { port } = await server.listen();
  const client = await TestClient.open(port);
  cleanup.push(async () => {
    client.close();
    await server.close();
  });
  return client;
}

function live(project: Project) {
  const sim = new Simulation(registry(), project);
  const model = new SimulationModbusModel(sim, buildModbusLayout(project, registry()));
  return { sim, model };
}

describe('mapa manual (bindings) — partida com retenção', () => {
  it('liga e desliga via coils e lê via discrete inputs (unit 1, sem CLP)', async () => {
    const { sim, model } = live(example('partida-retencao'));
    const c = await serve(model);
    const di = async () => await c.request([0x02, ...u16(0), ...u16(2)]);
    expect(await di()).toEqual([0x02, 1, 0b00]);
    expect(await c.request([0x05, ...u16(0), 0xff, 0x00])).toEqual([0x05, 0, 0, 0xff, 0x00]);
    await c.request([0x05, ...u16(0), 0x00, 0x00]);
    expect(await di()).toEqual([0x02, 1, 0b11]);
    await c.request([0x0f, ...u16(0), ...u16(2), 1, 0b10]);
    expect(await di()).toEqual([0x02, 1, 0b00]);
    expect(sim.getState('K1', 'energized')).toBe(false);
  });

  it('exceções: função, endereço não gravável, valor inválido, unit inexistente', async () => {
    const { model } = live(example('partida-retencao'));
    const c = await serve(model);
    expect(await c.request([0x2b, 0x0e, 0x01, 0x00])).toEqual([0xab, 0x01]);
    expect(await c.request([0x05, ...u16(50), 0xff, 0x00])).toEqual([0x85, 0x02]);
    expect(await c.request([0x05, ...u16(0), 0x12, 0x34])).toEqual([0x85, 0x03]);
    expect(await c.request([0x02, ...u16(0), ...u16(0)])).toEqual([0x82, 0x03]);
    expect(await c.request([0x02, ...u16(0), ...u16(2)], 9)).toEqual([0x82, 0x0a]);
    expect(await c.request([0x02, ...u16(100), ...u16(3)])).toEqual([0x02, 1, 0]); // não mapeado = 0
    expect((await c.request([0x02, ...u16(0), ...u16(1)], 255))[0]).toBe(0x02); // 255 → unidade padrão
  });
});

describe('mapa padrão do CLP (examples/clp-st-partida-alarme)', () => {
  it('layout: unit 1 = PLC1 com I, Q, M, MW, AI (bruto/float) e timers', () => {
    const layout = buildModbusLayout(example('clp-st-partida-alarme'), registry());
    expect(layout.issues).toEqual([]);
    expect(layout.units).toEqual([{ unit: 1, name: 'PLC1 (CLP)', plc: 'PLC1' }]);
    const find = (name: string) => layout.entries.find((e) => e.name === name)!;
    expect(find('PLC1 %I0')).toMatchObject({ table: 'discrete-input', address: 0, access: 'r' });
    expect(find('PLC1 %Q3')).toMatchObject({ table: 'coil', address: 3, access: 'r' });
    expect(find('PLC1 %M0')).toMatchObject({ table: 'coil', address: 100, access: 'rw' });
    expect(find('PLC1 %MW15')).toMatchObject({ table: 'holding-register', address: 15, type: 'int16', access: 'rw' });
    expect(find('PLC1 %AI1 (mA)')).toMatchObject({ table: 'input-register', address: 102, type: 'float32' });
    expect(find('PLC1 T3.ET')).toMatchObject({ table: 'input-register', address: 206, type: 'uint32' });
  });

  it('lê entradas, saídas, analógicas (0–27648 e float32) e tempo dos timers', async () => {
    const { sim, model } = live(example('clp-st-partida-alarme'));
    const c = await serve(model);
    sim.advance(10);
    expect(await c.request([0x02, ...u16(0), ...u16(4)])).toEqual([0x02, 1, 0b0001]); // I0 = S0 (NF) fechado
    expect(await c.regs(4, 0, 2)).toEqual([13824, 13824]); // 5 V e 12 mA = meia escala
    const f = await c.regs(4, 100, 4);
    expect(regsToFloat32(f[0]!, f[1]!, 'ABCD')).toBeCloseTo(5);
    expect(regsToFloat32(f[2]!, f[3]!, 'ABCD')).toBeCloseTo(12);

    sim.setState('S1', 'pressed', true);
    sim.setState('AI-S1', 'value', 8);
    sim.advance(1000);
    expect(await c.request([0x01, ...u16(0), ...u16(4)])).toEqual([0x01, 1, 0b0001]); // Q0 ligado (selo)
    const et = await c.regs(4, 200, 2);
    expect((et[0]! << 16) | et[1]!).toBeGreaterThanOrEqual(980); // T0 contando ~1 s

    sim.setState('AI-S2', 'value', 1); // 4-20 mA rompido
    sim.advance(10);
    const bad = await c.regs(4, 1, 1);
    expect(bad).toEqual([32767]);
    const nan = await c.regs(4, 102, 2);
    expect(Number.isNaN(regsToFloat32(nan[0]!, nan[1]!, 'ABCD'))).toBe(true);
  });

  it('escreve memória M (coil 100+) e setpoint MW (holding), recusa escrita em Q', async () => {
    const project = example('clp-st-partida-alarme');
    project.components.find((x) => x.id === 'PLC1')!.program = {
      language: 'st',
      source: 'Q2 := M0;\nQ3 := AI0 * 100 > MW0;\nMW1 := MW0 * 2;',
    };
    const { sim, model } = live(project);
    const c = await serve(model);
    expect(await c.request([0x05, ...u16(100), 0xff, 0x00])).toEqual([0x05, ...u16(100), 0xff, 0x00]);
    expect(await c.request([0x06, ...u16(0), ...u16(-200 & 0xffff)])).toEqual([0x06, 0, 0, ...u16(-200 & 0xffff)]);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').bits).toMatchObject({ M0: true, Q2: true, Q3: true });
    expect(await c.regs(3, 0, 2)).toEqual([0xff38, 0xfe70]); // -200 e -400 em complemento de 2
    await c.request([0x10, ...u16(0), ...u16(1), 2, ...u16(600)]);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').bits.Q3).toBe(false); // 500 > 600? não
    expect(await c.request([0x05, ...u16(2), 0xff, 0x00])).toEqual([0x85, 0x02]); // Q é do programa
  });

  it('CLP sem alimentação responde 0x0B; ordem de words CDAB', async () => {
    const project = example('clp-st-partida-alarme');
    project.wires = project.wires.filter((w) => !(w.to.component === 'PLC1' && w.to.terminal === 'L+'));
    project.modbus = { bindings: [], wordOrder: 'CDAB' };
    const { model } = live(project);
    const c = await serve(model);
    expect(await c.request([0x02, ...u16(0), ...u16(1)])).toEqual([0x82, 0x0b]);

    const ok = example('clp-st-partida-alarme');
    ok.modbus = { bindings: [], wordOrder: 'CDAB', plcUnits: { PLC1: 7 } };
    const b = live(ok);
    b.sim.advance(10);
    const c2 = await serve(b.model);
    const f = await c2.regs(4, 100, 2, 7);
    expect(regsToFloat32(f[0]!, f[1]!, 'CDAB')).toBeCloseTo(5);
  });

  it('CLP e mapa manual no mesmo projeto ganham units diferentes', () => {
    const p = example('clp-st-partida-alarme');
    p.modbus = { bindings: [{ table: 'coil', address: 0, ref: 'S1.pressed' }] };
    const layout = buildModbusLayout(p, registry());
    expect(layout.units.map((u) => [u.unit, u.name])).toEqual([[1, 'PLC1 (CLP)'], [2, 'Mapa manual']]);
    p.modbus = { bindings: [{ table: 'coil', address: 0, ref: 'S1.pressed' }], unitId: 1 };
    expect(buildModbusLayout(p, registry()).issues[0]).toMatch(/já usado/);
  });
});

describe('MemoryDataModel (registradores)', () => {
  it('FC03/06/16/04', async () => {
    const m = new MemoryDataModel(100);
    m.input[5] = 1234;
    const c = await serve(m);
    await c.request([0x06, ...u16(10), ...u16(0xabcd)]);
    await c.request([0x10, ...u16(11), ...u16(2), 4, ...u16(1), ...u16(2)]);
    expect(await c.regs(3, 10, 3)).toEqual([0xabcd, 1, 2]);
    expect(await c.regs(4, 5, 1)).toEqual([1234]);
    expect(await c.request([0x03, ...u16(99), ...u16(2)])).toEqual([0x83, 0x02]);
  });
});

describe('bridge WebSocket ⇄ Modbus TCP', () => {
  it('sem aba: 0x0B; com aba: lê a imagem e repassa escritas para a simulação', async () => {
    const bridge = new ModbusBridge({ modbusPort: 0, wsPort: 0 });
    const addr = await bridge.start();
    cleanup.push(() => bridge.stop());
    const c = await TestClient.open(addr.modbus.port);
    cleanup.push(() => c.close());

    expect(await c.request([0x02, ...u16(0), ...u16(1)])).toEqual([0x82, 0x0b]);

    // "navegador": simulação + modelo vivo, envia imagem e aplica escritas
    const project = example('clp-st-partida-alarme');
    project.components.find((x) => x.id === 'PLC1')!.program = { language: 'st', source: 'Q2 := M0;' };
    const { sim, model } = live(project);
    const ws = new WebSocket(`ws://127.0.0.1:${addr.ws.port}`);
    cleanup.push(() => ws.close());
    const sendImage = () => ws.send(JSON.stringify({ t: 'image', image: model.image() }));
    const writes: unknown[] = [];
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as BridgeToBrowser;
      if (m.t === 'write') {
        applyForwardedWrite(model, m.write);
        writes.push(m.write);
        sim.advance(10);
        sendImage();
      }
    });
    await new Promise<void>((r) => ws.once('open', () => r()));
    ws.send(JSON.stringify({ t: 'hello', protocol: 1, project: project.name }));
    sim.advance(10);
    sendImage();
    await new Promise((r) => setTimeout(r, 50));

    expect(await c.request([0x02, ...u16(0), ...u16(1)])).toEqual([0x02, 1, 1]); // I0
    expect(await c.regs(4, 0, 1)).toEqual([13824]);

    expect(await c.request([0x05, ...u16(100), 0xff, 0x00])).toEqual([0x05, ...u16(100), 0xff, 0x00]);
    await new Promise((r) => setTimeout(r, 50));
    expect(writes).toEqual([{ unit: 1, table: 'coil', address: 100, values: [true] }]);
    expect(sim.plcMemory('PLC1').bits.Q2).toBe(true);
    expect(await c.request([0x01, ...u16(2), ...u16(1)])).toEqual([0x01, 1, 1]); // Q2 já na imagem
    expect(await c.request([0x05, ...u16(2), 0xff, 0x00])).toEqual([0x85, 0x02]); // Q não gravável

    ws.send(JSON.stringify({ t: 'image', image: null })); // simulação parada
    await new Promise((r) => setTimeout(r, 50));
    expect(await c.request([0x02, ...u16(0), ...u16(1)])).toEqual([0x82, 0x0b]);
  });

  it('recusa WebSocket de origem que não seja local', async () => {
    const bridge = new ModbusBridge({ modbusPort: 0, wsPort: 0 });
    const addr = await bridge.start();
    cleanup.push(() => bridge.stop());
    const ws = new WebSocket(`ws://127.0.0.1:${addr.ws.port}`, { origin: 'https://site-qualquer.example' });
    const err = await new Promise<string>((r) => ws.once('error', (e) => r(String(e))));
    expect(err).toMatch(/401|403|Unexpected server response/);
  });

  it('aceita a origem liberada com --allow-origin (URL completa vira origem) e avisa a recusada', async () => {
    const log: string[] = [];
    const bridge = new ModbusBridge({ modbusPort: 0, wsPort: 0, allowedOrigins: ['https://usuario.github.io/eletric-automation-simulator/'], log: (l) => log.push(l) });
    expect(bridge.allowedOrigins).toEqual(['https://usuario.github.io']);
    const addr = await bridge.start();
    cleanup.push(() => bridge.stop());
    const ok = new WebSocket(`ws://127.0.0.1:${addr.ws.port}`, { origin: 'https://usuario.github.io' });
    await new Promise<void>((r, j) => {
      ok.once('open', () => r());
      ok.once('error', j);
    });
    ok.close();
    const bad = new WebSocket(`ws://127.0.0.1:${addr.ws.port}`, { origin: 'https://outro.github.io' });
    await new Promise((r) => bad.once('error', r));
    expect(log.some((l) => l.includes('recusada da origem https://outro.github.io') && l.includes('--allow-origin https://outro.github.io'))).toBe(true);
  });

  it('recusa --allow-origin inválido', () => {
    expect(normalizeOrigin(' http://localhost:4173/ ')).toBe('http://localhost:4173');
    expect(() => new ModbusBridge({ allowedOrigins: ['github.io'] })).toThrow(/origem inválida/);
    expect(() => new ModbusBridge({ allowedOrigins: ['file:///tmp/x'] })).toThrow(/origem inválida/);
  });
});

describe('IHM via bridge (cliente Modbus TCP)', () => {
  async function hmiSocket(port: number) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    cleanup.push(() => ws.close());
    await new Promise<void>((r) => ws.once('open', () => r()));
    ws.send(JSON.stringify({ t: 'hello', protocol: 1, project: 'teste', role: 'hmi' }));
    let id = 0;
    const waiting = new Map<number, (m: unknown) => void>();
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as { t: string; id?: number };
      if (m.t === 'mb-result') waiting.get(m.id!)?.(m);
    });
    return (req: object) =>
      new Promise<{ data?: (boolean | number)[]; exception?: number; error?: string }>((resolve) => {
        const i = ++id;
        waiting.set(i, resolve as (m: unknown) => void);
        ws.send(JSON.stringify({ t: 'mb', id: i, ...req }));
      });
  }

  it('IHM lê e escreve no CLP simulado através do bridge', async () => {
    const bridge = new ModbusBridge({ modbusPort: 0, wsPort: 0 });
    const addr = await bridge.start();
    cleanup.push(() => bridge.stop());

    // aba de simulação
    const project = example('clp-st-partida-alarme');
    project.components.find((x) => x.id === 'PLC1')!.program = { language: 'st', source: 'Q2 := M0;' };
    const { sim, model } = live(project);
    const simWs = new WebSocket(`ws://127.0.0.1:${addr.ws.port}`);
    cleanup.push(() => simWs.close());
    const push = () => simWs.send(JSON.stringify({ t: 'image', image: model.image() }));
    simWs.on('message', (d) => {
      const m = JSON.parse(String(d)) as BridgeToBrowser;
      if (m.t === 'write') {
        applyForwardedWrite(model, m.write);
        sim.advance(10);
        push();
      }
    });
    await new Promise<void>((r) => simWs.once('open', () => r()));
    simWs.send(JSON.stringify({ t: 'hello', protocol: 1, project: 'sim' }));
    sim.advance(10);
    push();
    await new Promise((r) => setTimeout(r, 50));

    const mb = await hmiSocket(addr.ws.port);
    const f = await mb({ unit: 1, fc: 4, address: 100, quantity: 2 });
    expect(regsToFloat32(f.data![0] as number, f.data![1] as number, 'ABCD')).toBeCloseTo(5);
    expect(await mb({ unit: 1, fc: 5, address: 100, values: [true] })).toEqual({ t: 'mb-result', id: 2, data: [] });
    await new Promise((r) => setTimeout(r, 50));
    expect((await mb({ unit: 1, fc: 1, address: 2, quantity: 1 })).data).toEqual([true]); // Q2 = M0
    expect((await mb({ unit: 1, fc: 5, address: 2, values: [true] })).exception).toBe(2);
    expect((await mb({ unit: 9, fc: 1, address: 0, quantity: 1 })).exception).toBe(0x0a);
  });

  it('IHM fala com outro equipamento Modbus (ex.: CLP real) e reporta falha de conexão', async () => {
    const bridge = new ModbusBridge({ modbusPort: 0, wsPort: 0 });
    const addr = await bridge.start();
    cleanup.push(() => bridge.stop());
    const plc = new MemoryDataModel(50);
    plc.holding[7] = 4321;
    const server = new ModbusTcpServer(plc, { port: 0 });
    const { port } = await server.listen();
    cleanup.push(() => server.close());

    const mb = await hmiSocket(addr.ws.port);
    expect((await mb({ host: '127.0.0.1', port, unit: 3, fc: 3, address: 7, quantity: 1 })).data).toEqual([4321]);
    await mb({ host: '127.0.0.1', port, unit: 3, fc: 16, address: 0, values: [1, 2] });
    expect(plc.holding.slice(0, 2)).toEqual([1, 2]);
    const off = await mb({ host: '127.0.0.1', port: 1, unit: 1, fc: 3, address: 0, quantity: 1 });
    expect(off.error).toMatch(/ECONNREFUSED|sem resposta/);
  });
});
