import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolvePlcSystems, validateProject, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { compileSt, addressSpaceOf } from '@quadrolab/plc';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = (): Project => loadProjectFile(join(root, 'examples/clp-modulos-expansao.project.json'));

describe('módulos de expansão do CLP', () => {
  it('endereça os módulos de forma contínua na ordem dos slots', () => {
    const p = example();
    // inverte a ordem no projeto: o slot decide, não a posição na lista
    p.components.reverse();
    const { systems, issues } = resolvePlcSystems(p, registry);
    expect(issues).toEqual([]);
    const s = systems.get('PLC1')!;
    expect(s.digitalInputs.map((x) => x.address)).toEqual(['I0', 'I1', 'I2', 'I3', ...Array.from({ length: 8 }, (_, i) => `I${i + 4}`)]);
    expect(s.digitalOutputs.find((x) => x.address === 'Q4')).toMatchObject({ component: 'SM2', terminal: 'Q0', supply: 'L+' });
    expect(s.analogOutputs.map((x) => `${x.component}.${x.terminal}=${x.address}`)).toEqual(['SM3.AQ0=AQ0', 'SM3.AQ1=AQ1']);
    expect(s.modules.map((m) => `${m.slot}:${m.id}`)).toEqual(['1:SM1', '2:SM2', '3:SM3']);
    expect(addressSpaceOf(s.behavior).analogOut).toEqual(['AQ0', 'AQ1']);
  });

  it('DI do módulo liga DO do módulo e AQ alimenta os indicadores', () => {
    const sim = new Simulation(registry, example());
    expect(sim.getState('SM1', 'powered')).toBe(true);
    sim.advance(20);
    expect(sim.getState('H1', 'lit')).toBe(false);
    expect(sim.getState('P1', 'value')).toBeCloseTo(5);
    expect(sim.getState('P2', 'value')).toBeCloseTo(5);

    sim.setState('S1', 'on', true);
    sim.advance(20);
    expect(sim.plcMemory('PLC1').bits.I4).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);

    sim.setState('AI-S1', 'value', 8);
    sim.advance(20);
    expect(sim.getState('P1', 'value')).toBeCloseTo(8);
    expect(sim.getState('P2', 'value')).toBeCloseTo(2);
    expect(sim.getState('H2', 'lit')).toBe(true);
    expect(sim.plcMemory('PLC1').aout.AQ0).toBeCloseTo(8);
  });

  it('CPU desligada derruba os módulos e zera as saídas', () => {
    const sim = new Simulation(registry, example());
    sim.setState('S1', 'on', true);
    sim.advance(20);
    expect(sim.getState('H1', 'lit')).toBe(true);
    sim.setState('PLC1', 'run', false);
    expect(sim.getState('H1', 'lit')).toBe(false);
    expect(sim.getState('P1', 'value')).toBe(0);
    const p = example();
    p.wires = p.wires.filter((w) => !(w.to.component === 'PLC1' && w.to.terminal === 'L+'));
    const off = new Simulation(registry, p);
    expect(off.getState('SM1', 'powered')).toBe(false);
  });

  it('saída analógica é limitada à faixa e indicador sem sinal mostra NaN', () => {
    const p = example();
    p.components.find((c) => c.id === 'PLC1')!.program = { language: 'st', source: 'AQ0 := 25.0; AQ1 := -3;' };
    p.wires = p.wires.filter((w) => !(w.to.component === 'P2' && w.to.terminal === 'COM'));
    const sim = new Simulation(registry, p);
    sim.advance(20);
    expect(sim.getState('P1', 'value')).toBe(10);
    expect(sim.getState('P2', 'value')).toBeNaN();
  });

  it('AQ em corrente lida por AI de corrente (laço 4–20 mA)', () => {
    const p: Project = {
      formatVersion: 1,
      name: 'laço',
      components: [
        { id: 'PS1', type: 'power-supply-24vdc' },
        { id: 'PLC1', type: 'plc-generic-4di4do', program: { language: 'st', source: 'AQ0 := 12.0; MW0 := AI2 * 10;' } },
        { id: 'SM1', type: 'plc-exp-aq2-ma', expansionOf: 'PLC1' },
        { id: 'SM2', type: 'plc-exp-ai4-ma', expansionOf: 'PLC1' },
      ],
      wires: [
        { id: 'a', from: { component: 'PS1', terminal: 'L+' }, to: { component: 'PLC1', terminal: 'L+' } },
        { id: 'b', from: { component: 'PS1', terminal: 'M' }, to: { component: 'PLC1', terminal: 'M' } },
        { id: 'c', from: { component: 'SM1', terminal: 'AQ0' }, to: { component: 'SM2', terminal: 'AI0' } },
        { id: 'd', from: { component: 'SM1', terminal: 'M' }, to: { component: 'PS1', terminal: 'M' } },
      ],
    };
    const sim = new Simulation(registry, p);
    sim.advance(30);
    // AI0..AI1 são da CPU; o módulo AI4 começa em AI2
    expect(sim.plcMemory('PLC1').analog.AI2).toBeCloseTo(12);
    expect(sim.plcMemory('PLC1').words.MW0).toBe(120);
    sim.setState('PLC1', 'run', false);
    sim.setState('PLC1', 'run', true);
    sim.advance(10);
    expect(sim.plcMemory('PLC1').analog.AI2).toBeCloseTo(12);
  });

  it('valida acoplamentos inválidos', () => {
    const base = example();
    const bad = (fn: (p: Project) => void) => {
      const p = structuredClone(base);
      fn(p);
      return validateProject(p, registry);
    };
    expect(bad((p) => (p.components.find((c) => c.id === 'SM1')!.expansionOf = 'PS1'))).toContainEqual(expect.stringContaining('não é um CLP'));
    expect(bad((p) => (p.components.find((c) => c.id === 'SM1')!.expansionOf = 'X9'))).toContainEqual(expect.stringContaining('não existe'));
    expect(bad((p) => (p.components.find((c) => c.id === 'SM2')!.slot = 1))).toContainEqual(expect.stringContaining('slot 1 usado'));
    expect(bad((p) => (p.components.find((c) => c.id === 'H1')!.expansionOf = 'PLC1'))).toContainEqual(expect.stringContaining('só vale para módulos'));
    expect(
      bad((p) => {
        for (let i = 0; i < 6; i++) p.components.push({ id: `SMX${i}`, type: 'plc-exp-di8', expansionOf: 'PLC1' });
      }),
    ).toContainEqual(expect.stringContaining('máximo é 8'));
    // módulo solto (sem CPU) é permitido: fica sem barramento
    const p = structuredClone(base);
    delete p.components.find((c) => c.id === 'SM1')!.expansionOf;
    delete p.components.find((c) => c.id === 'SM1')!.slot;
    expect(validateProject(p, registry)).toEqual([]);
    p.components.find((c) => c.id === 'PLC1')!.program = { language: 'st', source: '' };
    expect(new Simulation(registry, p).getState('SM1', 'powered')).toBe(false);
  });

  it('programa não compila endereço de módulo ausente; ST e Ladder escrevem AQ', () => {
    const sim = new Simulation(registry, example());
    expect(() => sim.setProgram('PLC1', { language: 'st', source: 'Q12 := TRUE;' })).toThrow(/Q12/);
    expect(() => sim.setProgram('PLC1', { language: 'st', source: 'AQ0 := I4;' })).toThrow(/booleana/);
    sim.setProgram('PLC1', {
      language: 'ladder',
      rungs: [{ branches: [[{ kind: 'no', address: 'I4' }]], output: { kind: 'move', address: 'AQ1', value: 3.5 } }],
    });
    sim.setState('S1', 'on', true);
    sim.advance(20);
    expect(sim.getState('P2', 'value')).toBeCloseTo(3.5);
    // AQ pode ser lida no próprio programa
    const space = addressSpaceOf(sim.plcBehavior('PLC1'));
    expect(() => compileSt('IF AQ0 > 5.0 THEN Q4 := TRUE; END_IF;', space)).not.toThrow();
  });

});
