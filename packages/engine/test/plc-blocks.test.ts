import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateProject, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = () => loadProjectFile(join(root, 'examples/clp-ladder-pid-nivel.project.json'));

describe('Blocos Ladder na engine (exemplo de nível com PID)', () => {
  it('exemplo valida e inicializa o setpoint na 1ª varredura', () => {
    const p = example();
    expect(validateProject(p, registry)).toEqual([]);
    const sim = new Simulation(registry, p);
    sim.advance(20);
    const mem = sim.plcMemory('PLC1');
    expect(mem.words.MW0).toBe(500);
    expect(mem.words.MW1).toBe(250); // LT1 = 8 mA → 25,0 %
    expect(mem.pids?.PID0?.enabled).toBe(false); // S1 desligado: PID congelado
    expect(sim.getState('FV1', 'value')).toBe(4); // AQ0 = 0 limitado à faixa 4–20 mA
  });

  it('PID em automático abre a válvula com nível abaixo do SP; manual fixa 12 mA', () => {
    const sim = new Simulation(registry, example());
    sim.setState('S1', 'on', true);
    sim.advance(1000);
    const out1 = sim.getState('FV1', 'value') as number;
    expect(out1).toBeGreaterThan(4);
    sim.advance(5000);
    expect(sim.getState('FV1', 'value') as number).toBeGreaterThan(out1); // integral age com erro persistente
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('S2', 'on', true);
    sim.advance(200);
    expect(sim.getState('FV1', 'value')).toBeCloseTo(12);
    expect(sim.plcMemory('PLC1').words.MW2).toBe(50);
  });

  it('nível alto por 2 s liga H1 e o contador por borda soma um alarme', () => {
    const sim = new Simulation(registry, example());
    sim.setState('LT1', 'value', 19);
    sim.advance(1990);
    expect(sim.getState('H1', 'lit')).toBe(false);
    sim.advance(100);
    expect(sim.getState('H1', 'lit')).toBe(true);
    sim.advance(500);
    expect(sim.plcMemory('PLC1').counters?.C0?.cv).toBe(1);
  });

  it('malha fechada AQ → AI (laço 4–20 mA) converge ao setpoint em tempo virtual', () => {
    const p: Project = {
      formatVersion: 1,
      name: 'laço PID',
      components: [
        { id: 'PS1', type: 'power-supply-24vdc' },
        {
          id: 'PLC1',
          type: 'plc-generic-4di4do',
          program: {
            language: 'ladder',
            rungs: [
              {
                branches: [[{ kind: 'nc', address: 'M7' }]],
                output: { kind: 'pid', address: 'PID0', output: 'AQ0', sp: 9.5, pv: 'AI2', kp: 0.3, ti: 0.5, td: 0, sampleMs: 50, outMin: 4, outMax: 20 },
              },
            ],
          },
        },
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
    sim.advance(30_000); // processo de ganho 1: τ ≈ Ti·(1 + Kp)/Kp ≈ 2,2 s
    const mem = sim.plcMemory('PLC1');
    expect(mem.analog.AI2).toBeCloseTo(9.5, 2);
    expect(mem.pids?.PID0?.out).toBeCloseTo(9.5, 2);
  });
});
