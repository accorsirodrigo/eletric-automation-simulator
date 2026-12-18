import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateManifest } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';
import { ModbusException, SimulationModbusModel, buildModbusLayout, float32ToRegs, regsToFloat32 } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const project = () => {
  const p = loadProjectFile(join(root, 'examples/clp-st-partida-alarme.project.json'));
  p.components.find((x) => x.id === 'PLC1')!.program = { language: 'st', source: 'MD1 := MD0 * 2.5;\nMW2 := MD0 * 10;\nQ2 := MD3 > 1.25;' };
  return p;
};

describe('memórias REAL (MD) no Modbus', () => {
  it('layout: MD0..MD15 como float32 rw a partir do holding register 100, sem sobrepor MW', () => {
    const layout = buildModbusLayout(project(), registry);
    expect(layout.issues).toEqual([]);
    const md = layout.entries.filter((e) => e.name.startsWith('PLC1 %MD'));
    expect(md).toHaveLength(16);
    expect(md[0]).toMatchObject({ table: 'holding-register', address: 100, type: 'float32', access: 'rw', name: 'PLC1 %MD0' });
    expect(md[15]).toMatchObject({ address: 130, name: 'PLC1 %MD15' });
  });

  it('FC16 escreve float32 (2 registradores), o programa usa e a leitura devolve float32', () => {
    for (const order of ['ABCD', 'CDAB'] as const) {
      const p = project();
      p.modbus = { bindings: [], wordOrder: order };
      const sim = new Simulation(registry, p);
      const model = new SimulationModbusModel(sim, buildModbusLayout(p, registry));
      model.writeRegisters(1, 100, float32ToRegs(1.1, order)); // MD0
      model.writeRegisters(1, 106, float32ToRegs(1.5, order)); // MD3
      sim.advance(10);
      const mem = sim.plcMemory('PLC1');
      expect(mem.reals!.MD0).toBe(Math.fround(1.1));
      expect(mem.reals!.MD1).toBeCloseTo(2.75, 5);
      expect(mem.words.MW2).toBe(11);
      expect(mem.bits.Q2).toBe(true);
      const r = model.readRegisters(1, 'holding-register', 102, 2);
      expect(regsToFloat32(r[0]!, r[1]!, order)).toBeCloseTo(2.75, 5);
      // imagem do bridge: as duas metades são graváveis
      expect(model.image().units[1]!.writable.hr).toEqual(expect.arrayContaining([100, 101, 130, 131]));
    }
  });

  it('FC06 numa metade combina com a outra; NaN é recusado', () => {
    const p = project();
    const sim = new Simulation(registry, p);
    const model = new SimulationModbusModel(sim, buildModbusLayout(p, registry));
    const [hi, lo] = float32ToRegs(-12.5, 'ABCD');
    model.writeRegisters(1, 104, [hi!]);
    model.writeRegisters(1, 105, [lo!]);
    expect(sim.plcMemory('PLC1').reals!.MD2).toBe(-12.5);
    expect(() => model.writeRegisters(1, 104, float32ToRegs(NaN, 'ABCD'))).toThrow(ModbusException);
    expect(sim.plcMemory('PLC1').reals!.MD2).toBe(-12.5);
  });

  it('registry recusa área MD sobreposta às words MW e exige modbus.reals com memoryReals', () => {
    const plc = structuredClone(registry.get('plc-generic-4di4do')) as unknown as { behaviors: Record<string, unknown>[] };
    const b = plc.behaviors[0]!;
    (b.modbus as Record<string, number>).reals = 10;
    expect(validateManifest(plc).join('\n')).toMatch(/words MW e memórias REAL MD se sobrepõem/);
    delete (b.modbus as Record<string, number>).reals;
    expect(validateManifest(plc).join('\n')).toMatch(/modbus.reals obrigatório com memoryReals/);
  });
});
