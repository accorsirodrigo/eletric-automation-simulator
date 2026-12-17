import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { buildModbusLayout, float32ToRegs } from '@quadrolab/modbus';
import { decodeTag, encodeWrite, generateHmi, planReads, sliceFor, type ResolvedTag } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('codec de tags', () => {
  it('int16 com sinal, float32 nas duas ordens, uint32, escala', () => {
    expect(decodeTag({ table: 'holding-register', address: 0, type: 'int16' }, [0xff38])).toBe(-200);
    expect(decodeTag({ table: 'input-register', address: 0, type: 'float32' }, float32ToRegs(8.5, 'ABCD'))).toBeCloseTo(8.5);
    expect(decodeTag({ table: 'input-register', address: 0, type: 'float32' }, float32ToRegs(8.5, 'CDAB'), 'CDAB')).toBeCloseTo(8.5);
    expect(decodeTag({ table: 'input-register', address: 0, type: 'uint32' }, [1, 2])).toBe(65538);
    const raw = { table: 'input-register' as const, address: 0, type: 'int16' as const, scale: { rawMin: 0, rawMax: 27648, engMin: 0, engMax: 10 } };
    expect(decodeTag(raw, [13824])).toBeCloseTo(5);
    expect(decodeTag({ table: 'coil', address: 3, type: 'bool' }, [true])).toBe(true);
  });

  it('escrita: coil FC05, int16 FC06 com escala, float32 FC16, recusa input register', () => {
    expect(encodeWrite({ table: 'coil', address: 100, type: 'bool' }, true)).toEqual({ fc: 5, address: 100, values: [true] });
    const sp = { table: 'holding-register' as const, address: 1, type: 'int16' as const, scale: { rawMin: 0, rawMax: 1000, engMin: 0, engMax: 10 } };
    expect(encodeWrite(sp, 2.5)).toEqual({ fc: 6, address: 1, values: [250] });
    expect(encodeWrite({ table: 'holding-register', address: 2, type: 'int16' }, -1)).toEqual({ fc: 6, address: 2, values: [0xffff] });
    expect(encodeWrite({ table: 'holding-register', address: 4, type: 'float32' }, 1.5).fc).toBe(16);
    expect(() => encodeWrite({ table: 'input-register', address: 0, type: 'int16' }, 1)).toThrow(/somente leitura/);
  });
});

describe('planejamento de polling', () => {
  it('junta endereços próximos e separa por unit/tabela', () => {
    const t = (unit: number, table: ResolvedTag['table'], address: number, type: ResolvedTag['type'] = 'int16'): ResolvedTag => ({ unit, table, address, type });
    const tags = [t(1, 'input-register', 100, 'float32'), t(1, 'input-register', 102, 'float32'), t(1, 'input-register', 0), t(1, 'coil', 0, 'bool'), t(1, 'coil', 3, 'bool'), t(1, 'coil', 100, 'bool'), t(2, 'coil', 0, 'bool')];
    const blocks = planReads(tags);
    expect(blocks).toEqual([
      { unit: 1, table: 'coil', address: 0, quantity: 4 },
      { unit: 1, table: 'coil', address: 100, quantity: 1 },
      { unit: 1, table: 'input-register', address: 0, quantity: 1 },
      { unit: 1, table: 'input-register', address: 100, quantity: 4 },
      { unit: 2, table: 'coil', address: 0, quantity: 1 },
    ]);
    expect(sliceFor(blocks[3]!, [1, 2, 3, 4], tags[1]!)).toEqual([3, 4]);
  });
});

describe('gerador de telas', () => {
  it('cria telas de operação e diagnóstico a partir do mapa do CLP', () => {
    const registry = createRegistryFromDir(join(root, 'components'));
    const project = loadProjectFile(join(root, 'examples/clp-st-partida-alarme.project.json'));
    const hmi = generateHmi(buildModbusLayout(project, registry));
    expect(hmi.connection.unitId).toBe(1);
    expect(hmi.screens.map((s) => s.title)).toEqual(['Operação', 'Diagnóstico']);
    const op = hmi.screens[0]!.widgets;
    expect(op.filter((w) => w.type === 'lamp')).toHaveLength(8);
    expect(op.find((w) => w.type === 'button')?.tag).toEqual({ table: 'coil', address: 100, type: 'bool' });
    expect(op.find((w) => w.type === 'setpoint')?.tag).toEqual({ table: 'holding-register', address: 0, type: 'int16' });
    expect(op.find((w) => w.type === 'alarm')).toMatchObject({ threshold: 32767, tag: { table: 'input-register', address: 1 } });
  });
});
