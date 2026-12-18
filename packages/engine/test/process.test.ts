import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry, validateManifest, validateProject, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { PROCESS_STEP_MS, Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = (name: string) => loadProjectFile(join(root, 'examples', `${name}.project.json`));

/** Fonte + tanque com bomba: P/V comandadas por chaves, chaves de nível em lâmpadas. */
const tankBench = (level = 30): Project => ({
  formatVersion: 1,
  name: 'tanque',
  components: [
    { id: 'PS1', type: 'power-supply-24vdc' },
    { id: 'S1', type: 'toggle-switch-no' },
    { id: 'S2', type: 'toggle-switch-no' },
    { id: 'TK1', type: 'process-tank-pump-24vdc', states: { level, consumption: 0 } },
    { id: 'HL', type: 'pilot-lamp-24vdc-yellow' },
    { id: 'HH', type: 'pilot-lamp-24vdc-red' },
    { id: 'P1', type: 'analog-meter-ma' },
  ],
  wires: [
    ['PS1.L+', 'S1.13'], ['S1.14', 'TK1.P'], ['PS1.L+', 'S2.13'], ['S2.14', 'TK1.V'], ['TK1.M', 'PS1.M'],
    ['PS1.L+', 'TK1.C'], ['TK1.LSL', 'HL.X1'], ['HL.X2', 'PS1.M'], ['TK1.LSH', 'HH.X1'], ['HH.X2', 'PS1.M'],
    ['TK1.LT', 'P1.SIG'], ['P1.COM', 'TK1.M'],
  ].map(([a, b], i) => {
    const [ac, at] = a!.split('.') as [string, string];
    const [bc, bt] = b!.split('.') as [string, string];
    return { id: `w${i}`, from: { component: ac, terminal: at }, to: { component: bc, terminal: bt } };
  }),
});

describe('processo integrador (tanque com bomba)', () => {
  it('bomba enche a 4 %/s, válvula esvazia a 3 %/s; transmissor 4–20 mA acompanha', () => {
    const sim = new Simulation(registry, tankBench(30));
    expect(validateProject(sim.project, registry)).toEqual([]);
    expect(sim.getState('P1', 'value')).toBeCloseTo(4 + 0.3 * 16); // 30 % → 8,8 mA
    sim.setState('S1', 'on', true);
    expect(sim.getState('TK1', 'pump')).toBe(true);
    sim.advance(5000);
    expect(sim.getState('TK1', 'level')).toBeCloseTo(50, 6);
    expect(sim.getState('P1', 'value')).toBeCloseTo(12);
    sim.setState('S2', 'on', true); // bomba + válvula: +1 %/s
    sim.advance(10_000);
    expect(sim.getState('TK1', 'level')).toBeCloseTo(60, 6);
    sim.setState('S1', 'on', false);
    sim.advance(10_000);
    expect(sim.getState('TK1', 'level')).toBeCloseTo(30, 6);
  });

  it('chaves de nível com histerese, transbordo e vazio', () => {
    const sim = new Simulation(registry, tankBench(50));
    expect(sim.getState('HL', 'lit')).toBe(false);
    expect(sim.getState('HH', 'lit')).toBe(false);
    sim.setState('S1', 'on', true);
    sim.advance(10_000); // 50 → 90 %
    expect(sim.getState('TK1', 'level')).toBeCloseTo(90, 6);
    expect(sim.getState('HH', 'lit')).toBe(true);
    sim.advance(5000); // limitado a 100 %
    expect(sim.getState('TK1', 'level')).toBe(100);
    expect(sim.getState('TK1', 'overflow')).toBe(true);
    expect(sim.getState('P1', 'value')).toBe(20);
    sim.setState('S1', 'on', false);
    sim.setState('S2', 'on', true);
    sim.advance(1000); // 97 %: LSH continua (histerese 2 %)
    expect(sim.getState('TK1', 'overflow')).toBe(false);
    expect(sim.getState('HH', 'lit')).toBe(true);
    sim.advance(1000); // 94 %
    expect(sim.getState('HH', 'lit')).toBe(true);
    sim.advance(1000); // 91 %
    expect(sim.getState('HH', 'lit')).toBe(true);
    sim.advance(1000); // 88 %: desliga só abaixo de 88
    sim.advance(PROCESS_STEP_MS);
    expect(sim.getState('HH', 'lit')).toBe(false);
    sim.advance(30_000);
    expect(sim.getState('TK1', 'level')).toBe(0);
    expect(sim.getState('TK1', 'empty')).toBe(true);
    expect(sim.getState('HL', 'lit')).toBe(true);
    expect(sim.getState('P1', 'value')).toBe(4);
  });

  it('determinístico: advance fracionado (inclusive fora da grade) = advance único', () => {
    const run = (chunks: number[]) => {
      const sim = new Simulation(registry, tankBench(20));
      sim.setState('S1', 'on', true);
      sim.setState('TK1', 'consumption', 35);
      const trace: number[] = [];
      sim.onChange((c) => c.component === 'TK1' && c.state === 'level' && trace.push(c.value as number));
      for (const c of chunks) sim.advance(c);
      return { snap: sim.snapshot(), trace };
    };
    const single = run([12_345]);
    const pieces = run([7, 13, 30, 1000, 333, 0, 4962, 6000]);
    const tiny = run(Array.from({ length: 12_345 }, () => 1));
    expect(pieces.snap).toEqual(single.snap);
    expect(tiny.snap).toEqual(single.snap);
    expect(pieces.trace).toEqual(single.trace);
    // 12 345 ms → 246 subpassos completos de 50 ms (12 300 ms): 20 + 12,3·(4 − 0,35)
    expect(single.snap.TK1!.level).toBeCloseTo(20 + 12.3 * (4 - 0.35), 3);
  });
});

describe('processo de 1ª ordem (forno)', () => {
  const ovenBench = (): Project => ({
    formatVersion: 1,
    name: 'forno',
    components: [
      { id: 'PS1', type: 'power-supply-24vdc' },
      { id: 'S1', type: 'toggle-switch-no' },
      { id: 'FO1', type: 'process-oven-24vdc', states: { setpoint: 200 } },
      { id: 'H1', type: 'pilot-lamp-24vdc-red' },
    ],
    wires: [
      { id: 'w1', from: { component: 'PS1', terminal: 'L+' }, to: { component: 'S1', terminal: '13' } },
      // termostato NF (11-12) em série com o SSR: liga/desliga sem CLP
      { id: 'w2', from: { component: 'S1', terminal: '14' }, to: { component: 'FO1', terminal: '11' } },
      { id: 'w3', from: { component: 'FO1', terminal: '12' }, to: { component: 'FO1', terminal: 'R' } },
      { id: 'w4', from: { component: 'FO1', terminal: 'M' }, to: { component: 'PS1', terminal: 'M' } },
      { id: 'w5', from: { component: 'S1', terminal: '14' }, to: { component: 'H1', terminal: 'X1' } },
      { id: 'w6', from: { component: 'FO1', terminal: '14' }, to: { component: 'H1', terminal: 'X1' } },
      { id: 'w7', from: { component: 'H1', terminal: 'X2' }, to: { component: 'PS1', terminal: 'M' } },
    ],
  });

  it('segue a solução exata de 1ª ordem (τ = 60 s, alvo 325 °C)', () => {
    const p = ovenBench();
    // SSR direto na chave (sem o termostato em série)
    p.wires = p.wires.filter((w) => w.id !== 'w2' && w.id !== 'w3');
    p.wires.push({ id: 'w8', from: { component: 'S1', terminal: '14' }, to: { component: 'FO1', terminal: 'R' } });
    const sim = new Simulation(registry, p);
    sim.setState('S1', 'on', true);
    expect(sim.getState('FO1', 'heater')).toBe(true);
    sim.advance(60_000);
    expect(sim.getState('FO1', 'temperature')).toBeCloseTo(325 - 300 * Math.exp(-1), 2);
    sim.advance(600_000); // 11 τ: no alvo, sem ultrapassar
    expect(sim.getState('FO1', 'temperature')).toBeLessThanOrEqual(325);
    expect(sim.getState('FO1', 'temperature')).toBeCloseTo(325, 1);
  });

  it('termostato NF em série com o SSR oscila entre ajuste − 5 °C e o ajuste, sem falha', () => {
    const sim = new Simulation(registry, ovenBench());
    sim.setState('S1', 'on', true);
    sim.advance(120_000);
    let lo = Infinity;
    let hi = -Infinity;
    let toggles = 0;
    sim.onChange((c) => c.component === 'FO1' && c.state === 'heater' && toggles++);
    for (let i = 0; i < 600; i++) {
      sim.advance(250);
      const t = sim.getState('FO1', 'temperature') as number;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    expect(toggles).toBeGreaterThan(4);
    expect(lo).toBeGreaterThan(194);
    expect(hi).toBeLessThan(202);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('desligado esfria até a temperatura ambiente', () => {
    const p = ovenBench();
    p.components[2]!.states = { temperature: 200, setpoint: 300 };
    const sim = new Simulation(registry, p);
    sim.advance(600_000);
    expect(sim.getState('FO1', 'temperature')).toBeCloseTo(25, 1);
  });
});

describe('validação dos behaviors de processo', () => {
  const base = {
    schemaVersion: 1, id: 'x', name: 'x', version: '1.0.0', category: 'Processos', prefix: 'TK',
    terminals: [{ id: 'A' }, { id: 'B' }],
  };
  it('recusa referências e parâmetros inválidos', () => {
    const issues = validateManifest({
      ...base,
      states: [
        { id: 'level', type: 'number', default: 0, control: { kind: 'slider', min: 0, max: 1 } },
        { id: 'raw', type: 'number', default: 0 },
        { id: 'sw', type: 'boolean', default: false, control: { kind: 'toggle' } },
      ],
      behaviors: [
        { type: 'process', model: 'first-order', state: 'level', min: 0, max: 100, unit: '%', inputs: [{ state: 'raw', gain: 1 }, { state: 'nada', gain: 1 }] },
        { type: 'threshold', input: 'sw', state: 'sw', mode: 'above', at: 'nada' },
        { type: 'analog-transmitter', signal: 'current', terminals: ['A', 'A'], state: 'sw', rangeMin: 0, rangeMax: 0, outMin: 4, outMax: 20 },
      ],
    });
    const text = issues.join('\n');
    expect(text).toMatch(/"level" é escrito pela engine/);
    expect(text).toMatch(/first-order exige timeConstantS/);
    expect(text).toMatch(/informe min\/max do estado "raw"/);
    expect(text).toMatch(/estado "nada" não existe/);
    expect(text).toMatch(/threshold.*"sw" precisa ser number/);
    expect(text).toMatch(/bornes repetidos/);
    expect(text).toMatch(/rangeMin e rangeMax iguais/);
  });

  it('componente de processo carregado em runtime funciona sem código novo', () => {
    const reg = new ComponentRegistry();
    reg.registerAll(['power-supply-24vdc', 'toggle-switch-no'].map((id) => registry.get(id)));
    reg.register({
      ...base,
      id: 'pressure-vessel',
      states: [
        { id: 'p', type: 'number', default: 0, label: 'Pressão (bar)' },
        { id: 'comp', type: 'boolean', default: false },
        { id: 'ok', type: 'boolean', default: false },
      ],
      terminals: [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }],
      behaviors: [
        { type: 'load', terminals: ['A', 'B'], state: 'comp', ratedVoltage: 24 },
        { type: 'process', model: 'first-order', state: 'p', min: 0, max: 10, unit: 'bar', timeConstantS: 2, inputs: [{ state: 'comp', gain: 8 }] },
        { type: 'threshold', input: 'p', state: 'ok', mode: 'above', at: 6, hysteresis: 0.5 },
        { type: 'contact', terminals: ['C', 'D'], normallyClosed: false, controlledBy: 'ok' },
      ],
    });
    const sim = new Simulation(reg, {
      formatVersion: 1,
      name: 'vaso',
      components: [{ id: 'PS1', type: 'power-supply-24vdc' }, { id: 'S1', type: 'toggle-switch-no' }, { id: 'V1', type: 'pressure-vessel' }],
      wires: [
        { id: 'a', from: { component: 'PS1', terminal: 'L+' }, to: { component: 'S1', terminal: '13' } },
        { id: 'b', from: { component: 'S1', terminal: '14' }, to: { component: 'V1', terminal: 'A' } },
        { id: 'c', from: { component: 'V1', terminal: 'B' }, to: { component: 'PS1', terminal: 'M' } },
      ],
    });
    sim.setState('S1', 'on', true);
    sim.advance(2000);
    expect(sim.getState('V1', 'p')).toBeCloseTo(8 * (1 - Math.exp(-1)), 2);
    expect(sim.getState('V1', 'ok')).toBe(false);
    sim.advance(2000);
    expect(sim.getState('V1', 'ok')).toBe(true);
  });
});

describe('malha fechada com processo simulado (exemplos)', () => {
  it('tanque: AI → SCALE (MD) → PID → AQ 4–20 mA converge ao SP e rejeita perturbação', () => {
    const p = example('processo-tanque-pid-nivel');
    expect(validateProject(p, registry)).toEqual([]);
    const sim = new Simulation(registry, p);
    sim.advance(1000);
    expect(sim.plcMemory('PLC1').reals).toMatchObject({ MD0: 50, MD2: 2, MD3: 10 });
    expect(sim.getState('TK1', 'valve')).toBe(4); // PID desabilitado: válvula fechada
    sim.setState('S1', 'on', true);
    sim.advance(90_000);
    expect(sim.getState('TK1', 'level') as number).toBeCloseTo(50, 0);
    expect(sim.getState('TK1', 'valve') as number).toBeCloseTo(8.8, 1); // 30 % compensa consumo de 50 %
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('TK1', 'consumption', 80);
    sim.advance(90_000);
    expect(Math.abs((sim.getState('TK1', 'level') as number) - 50)).toBeLessThan(0.2);
    expect(sim.plcMemory('PLC1').reals!.MD1).toBeCloseTo(50, 0);
    // novo setpoint em MD0 (REAL, como via Modbus/IHM)
    sim.plcWrite('PLC1', 'MD0', 72.5);
    sim.advance(90_000);
    expect(sim.getState('TK1', 'level') as number).toBeCloseTo(72.5, 0);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('forno: PID em ST com ganhos REAL converge; modo liga/desliga mantém a faixa', () => {
    const sim = new Simulation(registry, example('processo-forno-pid'));
    sim.setState('S1', 'on', true);
    sim.advance(150_000);
    expect(sim.getState('FO1', 'temperature') as number).toBeCloseTo(180, 0);
    expect(sim.getState('H1', 'lit')).toBe(true);
    sim.setState('S2', 'on', true);
    sim.advance(30_000);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 240; i++) {
      sim.advance(500);
      const t = sim.getState('FO1', 'temperature') as number;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    expect(lo).toBeGreaterThan(173);
    expect(hi).toBeLessThan(182);
    expect(sim.getState('FO1', 'power')).toBe(0); // AQ0 zerada fora do modo PID
  });
});
