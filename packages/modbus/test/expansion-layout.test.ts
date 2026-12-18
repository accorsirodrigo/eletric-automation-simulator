import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';
import { SimulationModbusModel, buildModbusLayout } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = () => loadProjectFile(join(root, 'examples/clp-modulos-expansao.project.json'));

describe('Modbus com módulos de expansão', () => {
  it('mapa Modbus cresce com os módulos (I/Q contínuos, AQ em float a partir do IR 300)', () => {
    const layout = buildModbusLayout(example(), registry);
    expect(layout.issues).toEqual([]);
    const names = (t: string) => layout.entries.filter((e) => e.table === t).map((e) => `${e.address}=${e.name}`);
    expect(names('discrete-input')).toContain('11=PLC1 %I11');
    expect(names('coil')).toContain('11=PLC1 %Q11');
    expect(names('input-register')).toEqual(expect.arrayContaining(['300=PLC1 %AQ0 (V)', '302=PLC1 %AQ1 (V)']));
  });

  it('até 8 módulos de saída cabem antes da área de memórias M (coil 100)', () => {
    const p = example();
    for (let i = 0; i < 5; i++) p.components.push({ id: `DO${i}`, type: 'plc-exp-do8', expansionOf: 'PLC1' });
    p.components.find((c) => c.id === 'SM1')!.slot = 6;
    p.components.find((c) => c.id === 'SM2')!.slot = 7;
    p.components.find((c) => c.id === 'SM3')!.slot = 8;
    p.components.filter((c) => c.id.startsWith('DO')).forEach((c, i) => (c.slot = i + 1));
    // 4 (CPU) + 6 × 8 = 52 saídas Q, sem invadir os coils M a partir de 100
    expect(buildModbusLayout(p, registry).issues).toEqual([]);
  });
});

describe('Modbus: contadores e PID', () => {
  it('CV dos contadores em IR 400.. (INT16) e PID em IR 500.. (SP, PV, OUT em float32)', () => {
    const p = loadProjectFile(join(root, 'examples/clp-ladder-pid-nivel.project.json'));
    const layout = buildModbusLayout(p, registry);
    expect(layout.issues).toEqual([]);
    const ir = layout.entries.filter((e) => e.table === 'input-register').map((e) => `${e.address}=${e.name}`);
    expect(ir).toEqual(expect.arrayContaining(['400=PLC1 C0.CV', '407=PLC1 C7.CV', '500=PLC1 PID0.SP', '502=PLC1 PID0.PV', '504=PLC1 PID0.OUT', '510=PLC1 PID1.OUT']));

    const sim = new Simulation(registry, p);
    const model = new SimulationModbusModel(sim, layout);
    sim.setState('S1', 'on', true);
    sim.setState('S2', 'on', true); // manual: saída = 12 mA
    sim.advance(500);
    const f32 = (regs: number[]) => new DataView(new Uint16Array([regs[1]!, regs[0]!]).buffer).getFloat32(0, true);
    const [sp, pv, out] = [0, 2, 4].map((k) => f32(model.readRegisters(1, 'input-register', 500 + k, 2)));
    expect(sp).toBeCloseTo(500);
    expect(pv).toBeCloseTo(250);
    expect(out).toBeCloseTo(12);
    expect(model.readRegisters(1, 'input-register', 400, 1)).toEqual([0]);
  });
});
