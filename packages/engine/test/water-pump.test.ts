import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { createRegistryFromDir } from '@quadrolab/core/node';
import type { Project } from '@quadrolab/core';
import { Simulation } from '../src';

const registry = createRegistryFromDir(fileURLToPath(new URL('../../../components', import.meta.url)));

const wire = (a: string, b: string, i: number) => {
  const [c1, t1] = a.split('.') as [string, string];
  const [c2, t2] = b.split('.') as [string, string];
  return { id: `w${i}`, from: { component: c1, terminal: t1 }, to: { component: c2, terminal: t2 } };
};

/** Boia (C-NA) → bobina do contator → relé de sobrecarga (95-96 no comando) → bomba → caixa. */
function panel(extra: string[] = []): Simulation {
  const project: Project = {
    formatVersion: 1,
    name: 'caixa',
    components: [
      { id: 'G', type: 'power-supply-220vac' },
      { id: 'TK', type: 'water-tank-level-relay-220vac' },
      { id: 'K', type: 'contactor-3p-220vac' },
      { id: 'FR', type: 'overload-relay-adjustable' },
      { id: 'M', type: 'submersible-pump-1cv-220vac' },
    ],
    wires: [
      'G.L TK.L', 'G.N TK.N',
      'G.L FR.95', 'FR.96 TK.C', 'TK.NA K.A1', 'K.A2 G.N',
      'G.L K.1', 'K.2 FR.1', 'FR.2 M.L', 'M.N G.N',
      'M.AGUA TK.AGUA',
      ...extra,
    ].map((w, i) => wire(...(w.split(' ') as [string, string]), i)),
  };
  return new Simulation(registry, project);
}

describe('bomba submersa, boia eletrônica e relé de sobrecarga', () => {
  it('enche a caixa até desligar e só religa no nível baixo', () => {
    const sim = panel();
    expect(sim.getState('M', 'running')).toBe(false); // 50 %: entre os dois pontos
    sim.setState('TK', 'level', 20);
    expect(sim.getState('M', 'running')).toBe(true);
    expect(sim.getState('TK', 'inflow')).toBe(true);
    sim.advance(10_000);
    expect(sim.getState('TK', 'level')).toBeCloseTo(50, 0); // continua do valor do slider
    sim.advance(20_000);
    expect(sim.getState('M', 'running')).toBe(false);
    expect(sim.getState('TK', 'level')).toBeGreaterThan(90);
    expect(sim.getState('TK', 'level')).toBeLessThan(91);
    sim.setState('TK', 'consumption', 100);
    sim.advance(29_000);
    expect(sim.getState('M', 'running')).toBe(false); // ainda acima de 30 %
    sim.advance(3_000);
    expect(sim.getState('M', 'running')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('desarma com corrente acima do ajuste pelo tempo de disparo e rearma', () => {
    const sim = panel();
    sim.setState('TK', 'level', 10);
    expect(sim.getState('FR', 'current')).toBe(7);
    sim.setState('M', 'current', 8); // igual ao ajuste: não desarma
    sim.advance(6_000);
    expect(sim.getState('FR', 'tripped')).toBe(false);
    sim.setState('M', 'current', 12);
    sim.advance(4_900);
    expect(sim.getState('FR', 'tripped')).toBe(false);
    sim.advance(200);
    expect(sim.getState('FR', 'tripped')).toBe(true);
    expect(sim.getState('M', 'running')).toBe(false);
    expect(sim.getState('K', 'energized')).toBe(false);
    expect(sim.getState('TK', 'inflow')).toBe(false);
    expect(sim.getState('FR', 'current')).toBe(0);
    sim.setState('M', 'current', 7);
    sim.setState('FR', 'tripped', false);
    expect(sim.getState('M', 'running')).toBe(true);
  });

  it('mede a corrente também no polo do neutro e não conta ramo em paralelo', () => {
    const viaNeutral = panel();
    viaNeutral.setState('TK', 'level', 10);
    expect(viaNeutral.getState('FR', 'current')).toBe(7);
    const bypass = panel(['FR.1 FR.2']); // jumper em paralelo com o polo
    bypass.setState('TK', 'level', 10);
    expect(bypass.getState('FR', 'current')).toBe(0);
  });

  it('boia sem 220 V não atua', () => {
    const sim = new Simulation(registry, { formatVersion: 1, name: 't', components: [{ id: 'TK', type: 'water-tank-level-relay-220vac', states: { level: 5 } }], wires: [] });
    expect(sim.getState('TK', 'need')).toBe(true);
    expect(sim.getState('TK', 'relay')).toBe(false);
  });

  it.each(['power-supply-5vdc', 'power-supply-24vdc', 'power-supply-220vac'])('bobina universal atua com %s', (supply) => {
    const [p, n] = registry.get(supply).terminals.map((t) => t.id) as [string, string];
    for (const type of ['relay-24vdc-1no1nc', 'relay-24vdc-2no2nc', 'interface-relay-24vdc-1co', 'contactor-2p-24vdc', 'contactor-3p-24vdc']) {
      const sim = new Simulation(registry, {
        formatVersion: 1,
        name: 't',
        components: [{ id: 'G', type: supply }, { id: 'K', type }],
        wires: [wire(`G.${p}`, 'K.A1', 0), wire('K.A2', `G.${n}`, 1)],
      });
      expect(sim.getState('K', 'energized')).toBe(true);
      expect(sim.lastResult.faults).toEqual([]);
    }
  });
});
