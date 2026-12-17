import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importPrototypeV05, type Project, type V05Model } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = () => createRegistryFromDir(join(root, 'components'));

/** Réplica do plcDemo() do protótipo v0.5 (mesmas ligações e programa Ladder). */
export function plcDemoV05(): V05Model {
  const comps: V05Model['components'] = [];
  const wires: V05Model['wires'] = [];
  const add = (tag: string, type: string, extra: Partial<V05Model['components'][number]> = {}) =>
    comps.push({ id: tag.toLowerCase().replace(/[^a-z0-9]/g, ''), type, tag, x: 0, y: 0, ...extra });
  const id = (tag: string) => tag.toLowerCase().replace(/[^a-z0-9]/g, '');
  let n = 0;
  const w = (a: string, p: string, b: string, q: string) => wires.push({ id: `w${++n}`, a: `${id(a)}:${p}`, b: `${id(b)}:${q}` });
  add('PS1', 'dc');
  add('S0', 'nc');
  add('S1', 'no');
  add('PLC1', 'plc', {
    program: [
      {
        comment: 'Retenção: parar e ligar',
        branches: [
          [{ addr: 'I0', kind: 'no' }, { addr: 'I1', kind: 'no' }],
          [{ addr: 'I0', kind: 'no' }, { addr: 'Q0', kind: 'no' }],
        ],
        out: { kind: 'coil', addr: 'Q0', ms: 0 },
      },
      { comment: 'Alarme: tensão igual ou acima de 7 V', branches: [[{ addr: 'AI0', kind: 'ge', threshold: 7 }]], out: { kind: 'coil', addr: 'Q1', ms: 0 } },
    ],
  });
  add('K1', 'relay');
  add('H1', 'lamp');
  add('AI-S1', 'sensorV', { value: 5 });
  add('AI-S2', 'sensorMA', { value: 12 });
  add('H2', 'lamp');
  for (const [a, p, b, q] of [
    ['PS1', '+24', 'PLC1', 'L+'], ['PS1', '0V', 'PLC1', 'M'], ['PS1', '+24', 'S0', '11'], ['S0', '12', 'PLC1', 'I0'],
    ['PS1', '+24', 'S1', '13'], ['S1', '14', 'PLC1', 'I1'], ['PLC1', 'Q0', 'K1', 'A1'], ['K1', 'A2', 'PS1', '0V'],
    ['PLC1', 'Q0', 'H1', 'X1'], ['H1', 'X2', 'PS1', '0V'], ['AI-S1', 'SIG', 'PLC1', 'AI0'], ['AI-S1', 'COM', 'PS1', '0V'],
    ['AI-S2', 'SIG', 'PLC1', 'AI1'], ['AI-S2', 'COM', 'PS1', '0V'], ['PLC1', 'Q1', 'H2', 'X1'], ['H2', 'X2', 'PS1', '0V'],
  ] as const) w(a, p, b, q);
  return { name: 'CLP · partida e sinal analógico', components: comps, wires };
}

const demo = (): Project => importPrototypeV05(plcDemoV05()).project;

describe('CLP no circuito (demo do protótipo)', () => {
  it('importa o programa Ladder e os sensores', () => {
    const { project, warnings } = importPrototypeV05(plcDemoV05());
    expect(warnings).toEqual([]);
    const plc = project.components.find((c) => c.id === 'PLC1')!;
    expect(plc.type).toBe('plc-generic-4di4do');
    expect(plc.program?.language).toBe('ladder');
    expect(project.components.find((c) => c.id === 'AI-S1')?.states).toEqual({ value: 5 });
  });

  it('partida com selo via programa: só muda com o tempo avançando (ciclo de varredura)', () => {
    const sim = new Simulation(registry(), demo());
    expect(sim.getState('PLC1', 'powered')).toBe(true);

    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits).toMatchObject({ I0: true, I1: false, Q0: false });

    sim.setState('S1', 'pressed', true);
    expect(sim.getState('K1', 'energized')).toBe(false); // ainda não houve scan
    sim.advance(10);
    expect(sim.getState('K1', 'energized')).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);

    sim.setState('S1', 'pressed', false);
    sim.advance(50);
    expect(sim.getState('K1', 'energized')).toBe(true); // selo em Q0

    sim.setState('S0', 'pressed', true);
    sim.advance(10);
    expect(sim.getState('K1', 'energized')).toBe(false);
    expect(sim.time).toBe(90);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('alarme analógico: AI0 >= 7 V liga Q1 / H2', () => {
    const sim = new Simulation(registry(), demo());
    sim.advance(10);
    expect(sim.plcMemory('PLC1').analog).toEqual({ AI0: 5, AI1: 12 });
    expect(sim.getState('H2', 'lit')).toBe(false);
    sim.setState('AI-S1', 'value', 7.5);
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('AI-S1', 'value', 6.9);
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(false);
  });

  it('sinal analógico inválido: COM desligado ou corrente fora de 3,6–21 mA', () => {
    const p = demo();
    p.wires = p.wires.filter((w) => !(w.from.component === 'AI-S1' && w.from.terminal === 'COM'));
    const sim = new Simulation(registry(), p);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').analog.AI0).toBeNull();
    sim.setState('AI-S2', 'value', 2);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').analog.AI1).toBeNull();
    sim.setState('AI-S2', 'value', 20.5);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').analog.AI1).toBe(20); // limitado à faixa nominal
  });

  it('STOP desliga saídas e mantém memória; perda de alimentação zera a memória', () => {
    const p = demo();
    // disjuntor Q9 na alimentação do CLP
    const feed = p.wires.find((w) => w.to.component === 'PLC1' && w.to.terminal === 'L+')!;
    feed.to = { component: 'Q9', terminal: '1' };
    p.components.push({ id: 'Q9', type: 'circuit-breaker-1p' });
    p.wires.push({ id: 'q9', from: { component: 'Q9', terminal: '2' }, to: { component: 'PLC1', terminal: 'L+' } });

    const sim = new Simulation(registry(), p);
    sim.setState('S1', 'pressed', true);
    sim.advance(10);
    sim.setState('S1', 'pressed', false);
    sim.advance(10);
    expect(sim.getState('K1', 'energized')).toBe(true);

    sim.setState('PLC1', 'run', false);
    expect(sim.getState('K1', 'energized')).toBe(false);
    expect(sim.plcMemory('PLC1').bits.Q0).toBe(true); // memória mantida em STOP
    sim.advance(100);
    const scans = sim.plcMemory('PLC1').scans;
    sim.advance(100);
    expect(sim.plcMemory('PLC1').scans).toBe(scans); // não varre em STOP

    sim.setState('Q9', 'on', false);
    expect(sim.getState('PLC1', 'powered')).toBe(false);
    expect(sim.plcMemory('PLC1').bits.Q0).toBe(false);
    sim.setState('Q9', 'on', true);
    sim.setState('PLC1', 'run', true);
    sim.advance(20);
    expect(sim.getState('K1', 'energized')).toBe(false); // selo perdido
  });

  it('entrada alimentada por outra fonte sem 0 V comum não é lida', () => {
    const p = demo();
    p.components.push({ id: 'PS2', type: 'power-supply-24vdc' });
    const w = p.wires.find((x) => x.from.component === 'PS1' && x.to.component === 'S1')!;
    w.from = { component: 'PS2', terminal: 'L+' };
    const sim = new Simulation(registry(), p);
    sim.setState('S1', 'pressed', true);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').bits.I1).toBe(false);
  });
});

describe('escrita externa (Modbus/IHM)', () => {
  it('setpoint em MW e comando por M valem no próximo ciclo', () => {
    const sim = new Simulation(registry(), demo());
    sim.setProgram('PLC1', { language: 'st', source: 'Q1 := M0 OR (AI0 * 100 > MW0);' });
    sim.plcWrite('PLC1', 'MW0', 900); // 9,00 V
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(false); // AI0 = 5 V
    sim.plcWrite('PLC1', 'M0', true);
    expect(sim.getState('H2', 'lit')).toBe(false); // ainda não varreu
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(true);
    expect(() => sim.plcWrite('PLC1', 'Q0', true)).toThrow(/somente M e MW/);
  });
});

describe('programas', () => {
  it('Structured Text com TON via setProgram', () => {
    const sim = new Simulation(registry(), demo());
    sim.setProgram('PLC1', {
      language: 'st',
      source: `(* liga K1 após segurar S1 por 0,5 s *)
               T0(IN := I1, PT := T#500ms);
               Q0 := T0.Q;`,
    });
    sim.setState('S1', 'pressed', true);
    sim.advance(400);
    expect(sim.getState('K1', 'energized')).toBe(false);
    sim.advance(200);
    expect(sim.getState('K1', 'energized')).toBe(true);
    expect(sim.project.components.find((c) => c.id === 'PLC1')?.program?.language).toBe('st');
  });

  it('programa inválido no projeto é recusado com mensagem clara', () => {
    const p = demo();
    p.components.find((c) => c.id === 'PLC1')!.program = { language: 'st', source: 'Q0 := I9;' };
    expect(() => new Simulation(registry(), p)).toThrow(/PLC1.*I9/s);
  });

  it('setProgram inválido não troca o programa em execução', () => {
    const sim = new Simulation(registry(), demo());
    expect(() => sim.setProgram('PLC1', { language: 'st', source: 'Q0 := ;' })).toThrow(/linha 1/);
    sim.setState('S1', 'pressed', true);
    sim.advance(10);
    expect(sim.getState('K1', 'energized')).toBe(true); // Ladder original segue rodando
  });

  it('determinístico: mesma sequência gera os mesmos eventos', () => {
    const run = () => {
      const sim = new Simulation(registry(), demo());
      const log: string[] = [];
      sim.onChange((c) => log.push(`${sim.time}:${c.component}.${c.state}=${String(c.value)}`));
      sim.setState('S1', 'pressed', true);
      sim.advance(35);
      sim.setState('AI-S1', 'value', 9);
      sim.advance(15);
      sim.setState('S0', 'pressed', true);
      sim.advance(10);
      return log;
    };
    expect(run()).toEqual(run());
  });
});

describe('exemplo em Structured Text (examples/clp-st-partida-alarme)', () => {
  it('alarme só após 2 s acima de 7 V, e por sinal 4-20 mA inválido', () => {
    const sim = new Simulation(registry(), loadProjectFile(join(root, 'examples/clp-st-partida-alarme.project.json')));
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(false);
    sim.setState('AI-S1', 'value', 8);
    sim.advance(1500);
    expect(sim.getState('H2', 'lit')).toBe(false);
    sim.advance(600);
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('AI-S1', 'value', 3);
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(false);
    sim.setState('AI-S2', 'value', 1); // fio rompido no 4-20 mA
    sim.advance(10);
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('AI-S2', 'value', 18); // 87,5 %
    sim.advance(10);
    expect(sim.plcMemory('PLC1').bits.M0).toBe(true);
  });
});
