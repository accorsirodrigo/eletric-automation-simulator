import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry, validateManifest, type ComponentInstance, type ComponentManifest, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

/** Regras elétricas da F7.0: inputVoltage, load.polarized e orçamento de corrente (overload). */

const root = fileURLToPath(new URL('../../../', import.meta.url));
const base = createRegistryFromDir(join(root, 'components'));

/** Registro com os manifestos do repositório + variantes de teste. */
function registryWith(...extra: ComponentManifest[]): ComponentRegistry {
  const r = new ComponentRegistry();
  r.registerAll(base.list());
  r.registerAll(extra);
  return r;
}

const clone = <T>(x: T): T => structuredClone(x) as T;

/** CLP de 5 V (entradas de 5 V), derivado do CLP genérico. */
function plc5v(opts: { inputVoltage?: number } = { inputVoltage: 5 }): ComponentManifest {
  const m = clone(base.get('plc-generic-4di4do')) as ComponentManifest & Record<string, unknown>;
  m.id = 'test-plc-5v';
  const b = m.behaviors.find((x) => x.type === 'plc-runtime')!;
  if (b.type !== 'plc-runtime') throw new Error();
  b.supply.voltage = 5;
  if (opts.inputVoltage === undefined) delete b.inputVoltage;
  else b.inputVoltage = opts.inputVoltage;
  delete b.outputMaxCurrentMa;
  return m;
}

let wid = 0;
const w = (a: string, b: string) => {
  const [ac, at] = a.split('.') as [string, string];
  const [bc, bt] = b.split('.') as [string, string];
  return { id: `w${++wid}`, from: { component: ac, terminal: at }, to: { component: bc, terminal: bt } };
};
const project = (components: ComponentInstance[], wires: ReturnType<typeof w>[]): Project => ({
  formatVersion: 1,
  name: 'teste',
  components,
  wires,
});
const kinds = (sim: Simulation) => sim.lastResult.faults.map((f) => f.kind);
const st = (source: string): ComponentInstance['program'] => ({ language: 'st', source });

describe('inputVoltage: sobretensão em entrada digital', () => {
  /** CLP de 5 V alimentado por G5; S1 leva o + de `from` (G5 ou G24) à entrada I0. */
  const inputProject = (from: 'G5.5V' | 'G24.L+', type = 'test-plc-5v') =>
    project(
      [
        { id: 'G5', type: 'power-supply-5vdc' },
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'S1', type: 'toggle-switch-no', states: { on: true } },
        { id: 'PLC1', type, program: st('Q0 := I0;') },
      ],
      [w('G5.5V', 'PLC1.L+'), w('G5.GND', 'PLC1.M'), w('G24.M', 'G5.GND'), w(from, 'S1.13'), w('S1.14', 'PLC1.I0')],
    );

  it('5 V numa entrada de 5 V lê 1 sem falha', () => {
    const sim = new Simulation(registryWith(plc5v()), inputProject('G5.5V'));
    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits.I0).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('24 V numa entrada de 5 V: falha input-overvoltage e a entrada lê 0', () => {
    const sim = new Simulation(registryWith(plc5v()), inputProject('G24.L+'));
    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits.I0).toBe(false);
    const f = sim.lastResult.faults.find((x) => x.kind === 'input-overvoltage')!;
    expect(f.message).toContain('I0');
    expect(f.message).toContain('24 V');
    expect(f.components).toEqual(expect.arrayContaining(['PLC1', 'G24']));
    // abrir a chave tira a falha
    sim.setState('S1', 'on', false);
    expect(kinds(sim)).not.toContain('input-overvoltage');
  });

  it('sem inputVoltage o comportamento antigo vale: lê 1 com qualquer tensão, sem falha', () => {
    const sim = new Simulation(registryWith(plc5v({})), inputProject('G24.L+'));
    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits.I0).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('+24 V sem referência no M do CLP não é lido nem gera falha', () => {
    const p = inputProject('G24.L+');
    p.wires = p.wires.filter((x) => !(x.from.component === 'G24' && x.from.terminal === 'M'));
    const sim = new Simulation(registryWith(plc5v()), p);
    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits.I0).toBe(false);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('CLP de 24 V (inputVoltage 24) aceita 24 V e o módulo DI herda a regra dele', () => {
    const di = clone(base.get('plc-exp-di8')) as ComponentManifest;
    di.id = 'test-di8-5v';
    const b = di.behaviors[0]!;
    if (b.type === 'plc-expansion') b.inputVoltage = 5;
    const p = project(
      [
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'S1', type: 'toggle-switch-no', states: { on: true } },
        { id: 'S2', type: 'toggle-switch-no', states: { on: true } },
        { id: 'PLC1', type: 'plc-generic-4di4do', program: st('Q0 := I0; Q1 := I4;') },
        { id: 'SM1', type: 'test-di8-5v', expansionOf: 'PLC1' },
      ],
      [w('G24.L+', 'PLC1.L+'), w('G24.M', 'PLC1.M'), w('G24.L+', 'S1.13'), w('S1.14', 'PLC1.I0'), w('G24.L+', 'S2.13'), w('S2.14', 'SM1.I0')],
    );
    const sim = new Simulation(registryWith(di), p);
    sim.advance(20);
    const mem = sim.plcMemory('PLC1').bits;
    expect(mem.I0).toBe(true); // CPU de 24 V
    expect(mem.I4).toBe(false); // módulo de 5 V com 24 V
    const f = sim.lastResult.faults.filter((x) => x.kind === 'input-overvoltage');
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toContain('SM1 (módulo de PLC1)');
    expect(f[0]!.components).toEqual(expect.arrayContaining(['SM1', 'PLC1', 'G24']));
  });
});

describe('load.polarized: LED/opto com polaridade', () => {
  const optoProject = (reversed: boolean) =>
    project(
      [
        { id: 'G5', type: 'power-supply-5vdc' },
        { id: 'U1', type: 'optocoupler-5v-to-24v' },
      ],
      reversed ? [w('G5.5V', 'U1.K'), w('U1.A', 'G5.GND')] : [w('G5.5V', 'U1.A'), w('U1.K', 'G5.GND')],
    );

  it('+ no A e − no K: conduz', () => {
    const sim = new Simulation(base, optoProject(false));
    expect(sim.getState('U1', 'active')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('invertido: não conduz e gera reverse-polarity', () => {
    const sim = new Simulation(base, optoProject(true));
    expect(sim.getState('U1', 'active')).toBe(false);
    const f = sim.lastResult.faults.find((x) => x.kind === 'reverse-polarity')!;
    expect(f.components).toEqual(['U1', 'G5']);
    expect(f.message).toContain('polaridade invertida');
  });

  it('carga sem polarized (sinaleiro) continua acendendo nos dois sentidos', () => {
    const p = project(
      [
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'H1', type: 'pilot-lamp-24vdc-red' },
      ],
      [w('G24.L+', 'H1.X2'), w('H1.X1', 'G24.M')],
    );
    const sim = new Simulation(base, p);
    expect(sim.getState('H1', 'lit')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('tensão errada tem prioridade sobre a polaridade (uma falha só)', () => {
    const p = project(
      [
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'U1', type: 'optocoupler-5v-to-24v' },
      ],
      [w('G24.L+', 'U1.K'), w('U1.A', 'G24.M')],
    );
    const sim = new Simulation(base, p);
    expect(kinds(sim)).toEqual(['voltage-mismatch']);
  });
});

describe('orçamento de corrente declarativo (overload)', () => {
  /** n módulos relé 5 V (70 mA cada) ligados direto na fonte de 5 V (500 mA). */
  const relayModules = (n: number) =>
    project(
      [{ id: 'G5', type: 'power-supply-5vdc' }, ...Array.from({ length: n }, (_, i) => ({ id: `K${i + 1}`, type: 'relay-module-5v-1ch' }))],
      Array.from({ length: n }, (_, i) => [w('G5.5V', `K${i + 1}.IN`), w(`K${i + 1}.GND`, 'G5.GND')]).flat(),
    );

  it('fonte dentro do limite: sem falha (7 × 70 = 490 mA ≤ 500 mA)', () => {
    const sim = new Simulation(base, relayModules(7));
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('fonte acima do limite: overload, mas as cargas continuam ligadas (só aviso)', () => {
    const sim = new Simulation(base, relayModules(8));
    expect(kinds(sim)).toEqual(['overload']);
    const f = sim.lastResult.faults[0]!;
    expect(f.message).toContain('G5: sobrecarga em fonte — 560 mA');
    expect(f.message).toContain('limite 500 mA');
    expect(f.components[0]).toBe('G5');
    expect(f.components).toHaveLength(9);
    for (let i = 1; i <= 8; i++) expect(sim.getState(`K${i}`, 'energized')).toBe(true);
  });

  it('cargas desligadas não contam', () => {
    const p = relayModules(8);
    p.components.push({ id: 'S1', type: 'toggle-switch-no' });
    p.wires = p.wires.filter((x) => !(x.to.component === 'K8' && x.to.terminal === 'IN'));
    p.wires.push(w('G5.5V', 'S1.13'), w('S1.14', 'K8.IN'));
    const sim = new Simulation(base, p);
    expect(sim.lastResult.faults).toEqual([]);
    sim.setState('S1', 'on', true);
    expect(kinds(sim)).toEqual(['overload']);
    sim.setState('S1', 'on', false);
    expect(sim.lastResult.faults).toEqual([]);
  });

  /** Q0 do CLP alimenta n contatores (125 mA cada); H1 vem direto do L+. */
  const outputProject = (n: number) =>
    project(
      [
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'PLC1', type: 'plc-generic-4di4do', program: st('Q0 := TRUE;') },
        { id: 'H1', type: 'pilot-lamp-24vdc-green' },
        ...Array.from({ length: n }, (_, i) => ({ id: `KM${i + 1}`, type: 'contactor-3p-24vdc' })),
      ],
      [
        w('G24.L+', 'PLC1.L+'),
        w('G24.M', 'PLC1.M'),
        w('G24.L+', 'H1.X1'),
        w('H1.X2', 'G24.M'),
        ...Array.from({ length: n }, (_, i) => [w('PLC1.Q0', `KM${i + 1}.A1`), w(`KM${i + 1}.A2`, 'G24.M')]).flat(),
      ],
    );

  it('saída do CLP dentro do limite: 4 × 125 = 500 mA, sem falha (H1 no L+ não conta para Q0)', () => {
    const sim = new Simulation(base, outputProject(4));
    sim.advance(20);
    expect(sim.getState('KM4', 'energized')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('saída do CLP acima do limite: overload na Q0 com as cargas atribuídas a ela', () => {
    const sim = new Simulation(base, outputProject(5));
    expect(sim.lastResult.faults).toEqual([]); // CLP ainda não varreu: Q0 desligada
    sim.advance(20);
    const f = sim.lastResult.faults.filter((x) => x.kind === 'overload');
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toContain('PLC1: sobrecarga em saída Q0 (Q0) — 625 mA');
    expect(f[0]!.message).not.toContain('H1');
    expect(f[0]!.components).toEqual(['PLC1', 'KM1', 'KM2', 'KM3', 'KM4', 'KM5']);
    // CLP em STOP: saída desligada, sem falha
    sim.setState('PLC1', 'run', false);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('carga atrás de contato conta para a saída que a alimenta', () => {
    const p = outputProject(4);
    p.components.push({ id: 'S1', type: 'toggle-switch-no' }, { id: 'H2', type: 'pilot-lamp-24vdc-red' });
    p.wires.push(w('PLC1.Q0', 'S1.13'), w('S1.14', 'H2.X1'), w('H2.X2', 'G24.M'));
    const sim = new Simulation(base, p);
    sim.advance(20);
    expect(sim.lastResult.faults).toEqual([]);
    sim.setState('S1', 'on', true);
    expect(sim.lastResult.faults.map((f) => f.message)).toEqual([expect.stringContaining('520 mA')]);
  });

  it('saída de módulo DO usa o limite do módulo', () => {
    const p = project(
      [
        { id: 'G24', type: 'power-supply-24vdc' },
        { id: 'PLC1', type: 'plc-generic-4di4do', program: st('Q4 := TRUE;') },
        { id: 'SM1', type: 'plc-exp-do8', expansionOf: 'PLC1' },
        ...Array.from({ length: 5 }, (_, i) => ({ id: `KM${i + 1}`, type: 'contactor-3p-24vdc' })),
      ],
      [
        w('G24.L+', 'PLC1.L+'),
        w('G24.M', 'PLC1.M'),
        w('G24.L+', 'SM1.L+'),
        ...Array.from({ length: 5 }, (_, i) => [w('SM1.Q0', `KM${i + 1}.A1`), w(`KM${i + 1}.A2`, 'G24.M')]).flat(),
      ],
    );
    const sim = new Simulation(base, p);
    sim.advance(20);
    const f = sim.lastResult.faults.find((x) => x.kind === 'overload')!;
    expect(f.message).toContain('SM1 (módulo de PLC1): sobrecarga em saída Q4 (Q0)');
  });

  it('manifestos sem currentMa/maxCurrentMa não entram na conta', () => {
    const lamp = clone(base.get('pilot-lamp-24vdc-red')) as ComponentManifest;
    lamp.id = 'test-lamp-sem-consumo';
    for (const b of lamp.behaviors) if (b.type === 'load') delete b.currentMa;
    const p = outputProject(0);
    p.components.push(...Array.from({ length: 40 }, (_, i) => ({ id: `HX${i}`, type: 'test-lamp-sem-consumo' })));
    p.wires.push(...Array.from({ length: 40 }, (_, i) => [w('PLC1.Q0', `HX${i}.X1`), w(`HX${i}.X2`, 'G24.M')]).flat());
    const sim = new Simulation(registryWith(lamp), p);
    sim.advance(20);
    expect(sim.getState('HX39', 'lit')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });
});

describe('compatibilidade e validação', () => {
  it('todos os exemplos continuam sem falha com os controles acionados', () => {
    const dir = join(root, 'examples');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.project.json'))) {
      const p = loadProjectFile(join(dir, f));
      const sim = new Simulation(base, p);
      sim.advance(100);
      expect(sim.lastResult.faults, f).toEqual([]);
    }
    const sim = new Simulation(base, loadProjectFile(join(dir, 'eletronica-interface-5v-24v.project.json')));
    sim.setState('S1', 'pressed', true);
    sim.setState('S2', 'on', true);
    sim.setState('S3', 'on', true);
    sim.advance(40);
    expect(sim.getState('H1', 'lit')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('registro recusa campos fora do lugar ou inválidos', () => {
    const di = clone(base.get('plc-exp-di8')) as ComponentManifest;
    const b = di.behaviors[0]!;
    if (b.type === 'plc-expansion') b.outputMaxCurrentMa = 500;
    expect(validateManifest(di)).toContain('behaviors[0] (plc-expansion): outputMaxCurrentMa sem saídas digitais');

    const lamp = clone(base.get('pilot-lamp-24vdc-red')) as ComponentManifest;
    for (const x of lamp.behaviors) if (x.type === 'load') x.currentMa = -1;
    expect(validateManifest(lamp).join('\n')).toMatch(/currentMa|oneOf|must/);

    const g = clone(base.get('power-supply-5vdc')) as ComponentManifest;
    for (const x of g.behaviors) if (x.type === 'power-source') x.maxCurrentMa = 0;
    expect(validateManifest(g).length).toBeGreaterThan(0);
  });
});

describe('exemplo orcamento-corrente', () => {
  const example = () => loadProjectFile(join(root, 'examples/orcamento-corrente.project.json'));

  it('fonte 5 V: 6 módulos (420 mA) ok; com S2 são 8 (560 mA) → overload em G5', () => {
    const sim = new Simulation(base, example());
    sim.setState('S1', 'on', true);
    expect(sim.lastResult.faults).toEqual([]);
    sim.setState('S2', 'on', true);
    expect(sim.lastResult.faults.map((f) => f.message)).toEqual([expect.stringMatching(/^G5: sobrecarga em fonte — 560 mA/)]);
    expect(sim.getState('K8', 'energized')).toBe(true);
  });

  it('saída Q0: 3 contatores (375 mA) ok; com S4 são 5 (625 mA) → overload em PLC1 Q0', () => {
    const sim = new Simulation(base, example());
    sim.setState('S3', 'on', true);
    sim.advance(20);
    expect(sim.getState('KM3', 'energized')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
    sim.setState('S4', 'on', true);
    expect(sim.lastResult.faults.map((f) => f.message)).toEqual([expect.stringMatching(/^PLC1: sobrecarga em saída Q0 \(Q0\) — 625 mA/)]);
  });
});
