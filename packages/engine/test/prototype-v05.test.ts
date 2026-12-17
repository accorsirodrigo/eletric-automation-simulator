import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importPrototypeV05, type Project, type V05Model } from '@quadrolab/core';
import { createRegistryFromDir } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = () => createRegistryFromDir(join(root, 'components'));

/** Réplica do demo('partida') do protótipo v0.5 (mesmos tipos, tags e ligações). */
function prototypeDemo(): V05Model {
  const comps: V05Model['components'] = [];
  const wires: V05Model['wires'] = [];
  const add = (id: string, type: string, extra: Partial<V05Model['components'][number]> = {}) =>
    comps.push({ id: id.toLowerCase(), type, tag: id, x: 0, y: 0, ...extra });
  let n = 0;
  const w = (a: string, p: string, b: string, q: string) => wires.push({ id: `w${++n}`, a: `${a.toLowerCase()}:${p}`, b: `${b.toLowerCase()}:${q}` });
  add('PS1', 'dc');
  add('SE1', 'emergency', { state: false });
  add('S0', 'nc', { state: false });
  add('S1', 'no', { state: false });
  add('KM1', 'contact3', { state: false });
  add('H1', 'lamp');
  add('F1', 'ac');
  add('Q1', 'breaker3', { state: true });
  add('FR1', 'overload', { state: false });
  add('M1', 'motor');
  add('PLC1', 'plc', { program: [] });
  w('PS1', '+24', 'SE1', '11');
  w('S0', '12', 'S1', '13');
  w('S1', '14', 'KM1', 'A1');
  w('S0', '12', 'KM1', '13');
  w('KM1', '14', 'KM1', 'A1');
  w('KM1', 'A2', 'PS1', '0V');
  w('KM1', 'A1', 'H1', 'X1');
  w('H1', 'X2', 'PS1', '0V');
  (['L1', 'L2', 'L3'] as const).forEach((p, i) => {
    w('F1', p, 'Q1', ['1', '3', '5'][i]!);
    w('Q1', ['2', '4', '6'][i]!, 'KM1', ['1', '3', '5'][i]!);
    w('KM1', ['2', '4', '6'][i]!, 'FR1', ['1', '3', '5'][i]!);
    w('FR1', ['2', '4', '6'][i]!, 'M1', ['U', 'V', 'W'][i]!);
  });
  w('SE1', '12', 'FR1', '95');
  w('FR1', '96', 'S0', '11');
  w('PLC1', 'I0', 'S0', '11');
  return { name: 'Partida direta · exemplo', components: comps, wires, board: { width: 1300, height: 820, rails: [] } };
}

describe('importador v0.5', () => {
  it('converte o demo de partida direta (incluindo o CLP sem programa)', () => {
    const { project, warnings } = importPrototypeV05(prototypeDemo());
    expect(warnings).toEqual([]);
    expect(project.components.find((c) => c.id === 'PLC1')?.program).toEqual({ language: 'ladder', rungs: [] });
    expect(project.wires.find((w) => w.from.component === 'PS1')?.from.terminal).toBe('L+');
    expect(project.components.find((c) => c.id === 'Q1')?.states).toEqual({ on: true });
  });

  it('partida direta trifásica: liga, motor gira, térmico e emergência desligam', () => {
    const { project } = importPrototypeV05(prototypeDemo());
    const sim = new Simulation(registry(), project);

    sim.setState('S1', 'pressed', true);
    sim.setState('S1', 'pressed', false);
    expect(sim.getState('KM1', 'energized')).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);
    expect(sim.getState('M1', 'running')).toBe(true);
    expect(sim.getState('M1', 'reverse')).toBe(false);
    expect(sim.lastResult.faults).toEqual([]);

    sim.setState('FR1', 'tripped', true); // sobrecarga: abre 95-96 e os polos
    expect(sim.getState('KM1', 'energized')).toBe(false);
    expect(sim.getState('M1', 'running')).toBe(false);

    sim.setState('FR1', 'tripped', false); // rearme não religa sozinho
    expect(sim.getState('KM1', 'energized')).toBe(false);

    sim.setState('S1', 'pressed', true);
    sim.setState('S1', 'pressed', false);
    expect(sim.getState('M1', 'running')).toBe(true);
    sim.setState('SE1', 'latched', true); // emergência
    expect(sim.getState('M1', 'running')).toBe(false);
    sim.setState('SE1', 'latched', false);
    expect(sim.getState('M1', 'running')).toBe(false);
  });

  it('disjuntor desligado no projeto impede o motor de girar', () => {
    const v05 = prototypeDemo();
    v05.components.find((c) => c.tag === 'Q1')!.state = false;
    const sim = new Simulation(registry(), importPrototypeV05(v05).project);
    sim.setState('S1', 'pressed', true);
    expect(sim.getState('KM1', 'energized')).toBe(true);
    expect(sim.getState('M1', 'running')).toBe(false);
  });
});

describe('primitivas novas', () => {
  const base = (): Project => importPrototypeV05(prototypeDemo()).project;

  it('motor com duas fases invertidas gira em sentido reverso', () => {
    const p = base();
    const wU = p.wires.find((w) => w.to.component === 'M1' && w.to.terminal === 'U')!;
    const wV = p.wires.find((w) => w.to.component === 'M1' && w.to.terminal === 'V')!;
    wU.to.terminal = 'V';
    wV.to.terminal = 'U';
    const sim = new Simulation(registry(), p);
    sim.setState('S1', 'pressed', true);
    expect(sim.getState('M1', 'running')).toBe(true);
    expect(sim.getState('M1', 'reverse')).toBe(true);
  });

  it('motor com uma fase faltando não gira', () => {
    const p = base();
    p.wires = p.wires.filter((w) => !(w.to.component === 'M1' && w.to.terminal === 'W'));
    const sim = new Simulation(registry(), p);
    sim.setState('S1', 'pressed', true);
    expect(sim.getState('M1', 'running')).toBe(false);
  });

  it('curto entre fases é detectado', () => {
    const p = base();
    p.wires.push({ id: 'curto', from: { component: 'F1', terminal: 'L1' }, to: { component: 'F1', terminal: 'L2' } });
    const sim = new Simulation(registry(), p);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('short-circuit');
  });

  it('curto entre 24 Vcc e fase é detectado', () => {
    const p = base();
    p.wires.push({ id: 'curto', from: { component: 'PS1', terminal: 'L+' }, to: { component: 'F1', terminal: 'L1' } });
    const sim = new Simulation(registry(), p);
    const f = sim.lastResult.faults.find((x) => x.kind === 'short-circuit');
    expect(f?.components).toEqual(['F1', 'PS1']);
  });

  it('seletora I-0-II comuta entre duas vias', () => {
    const p: Project = {
      formatVersion: 1,
      name: 'seletora',
      components: [
        { id: 'G1', type: 'power-supply-24vdc' },
        { id: 'SA1', type: 'selector-switch-3pos' },
        { id: 'H1', type: 'pilot-lamp-24vdc-green' },
        { id: 'H2', type: 'pilot-lamp-24vdc-red' },
        { id: 'X0', type: 'distribution-block-4' },
      ],
      wires: [
        { id: '1', from: { component: 'G1', terminal: 'L+' }, to: { component: 'SA1', terminal: 'C' } },
        { id: '2', from: { component: 'SA1', terminal: 'I' }, to: { component: 'H1', terminal: 'X1' } },
        { id: '3', from: { component: 'SA1', terminal: 'II' }, to: { component: 'H2', terminal: 'X1' } },
        { id: '4', from: { component: 'G1', terminal: 'M' }, to: { component: 'X0', terminal: '1' } },
        { id: '5', from: { component: 'X0', terminal: '2' }, to: { component: 'H1', terminal: 'X2' } },
        { id: '6', from: { component: 'X0', terminal: '3' }, to: { component: 'H2', terminal: 'X2' } },
      ],
    };
    const sim = new Simulation(registry(), p);
    const lamps = () => [sim.getState('H1', 'lit'), sim.getState('H2', 'lit')];
    expect(lamps()).toEqual([false, false]);
    sim.setState('SA1', 'position', 1);
    expect(lamps()).toEqual([true, false]);
    sim.setState('SA1', 'position', 2);
    expect(lamps()).toEqual([false, true]);
    expect(() => sim.setState('SA1', 'position', 3)).toThrow(/inválida/);
  });

  it('estado inicial inválido no projeto é recusado', () => {
    const p = base();
    p.components.find((c) => c.id === 'KM1')!.states = { energized: true };
    expect(() => new Simulation(registry(), p)).toThrow(/calculado/);
  });
});
