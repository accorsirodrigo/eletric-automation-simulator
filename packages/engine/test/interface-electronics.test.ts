import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = (): Project => loadProjectFile(join(root, 'examples/eletronica-interface-5v-24v.project.json'));

describe('eletrônica de interface 5 V ↔ 24 V (só manifestos)', () => {
  it('botão de 5 V chega isolado no CLP e o relé de interface acende H1', () => {
    const sim = new Simulation(registry, example());
    sim.advance(20);
    expect(sim.lastResult.faults).toEqual([]); // GND de 5 V unido ao M de 24 V não é curto
    expect(sim.getState('H1', 'lit')).toBe(false);
    sim.setState('S1', 'pressed', true);
    sim.advance(20);
    expect(sim.getState('U1', 'active')).toBe(true);
    expect(sim.plcMemory('PLC1').bits.I0).toBe(true);
    expect(sim.getState('K1', 'energized')).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);
  });

  it('ULN2003 absorve para o GND comum e o módulo relé 5 V chaveia 24 V', () => {
    const sim = new Simulation(registry, example());
    sim.setState('S2', 'on', true);
    expect(sim.getState('U2', 'ch1')).toBe(true);
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('S3', 'on', true);
    expect(sim.getState('K2', 'energized')).toBe(true);
    expect(sim.getState('H3', 'lit')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('sem GND comum o ULN2003 não fecha o circuito da carga de 24 V', () => {
    const p = example();
    p.wires = p.wires.filter((w) => !(w.from.component === 'G5' && w.from.terminal === 'GND' && w.to.component === 'G24'));
    const sim = new Simulation(registry, p);
    sim.setState('S2', 'on', true);
    expect(sim.getState('U2', 'ch1')).toBe(true);
    expect(sim.getState('H2', 'lit')).toBe(false);
  });

  it('5 V na entrada de 24 V (e vice-versa) dá falha de tensão; +5 V no +24 V é curto', () => {
    const p = example();
    // entrada do módulo relé 5 V ligada direto no +24 V
    p.wires = p.wires.map((w) => (w.to.component === 'K2' && w.to.terminal === 'IN' ? { ...w, from: { component: 'G24', terminal: 'L+' } } : w));
    const sim = new Simulation(registry, p);
    expect(sim.getState('K2', 'energized')).toBe(false);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('voltage-mismatch');

    const q = example();
    q.wires.push({ id: 'curto', from: { component: 'G5', terminal: '5V' }, to: { component: 'G24', terminal: 'L+' } });
    expect(new Simulation(registry, q).lastResult.faults.map((f) => f.kind)).toContain('short-circuit');
  });
});
