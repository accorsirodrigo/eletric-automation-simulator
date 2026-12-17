import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { buildModbusLayout } from '../src';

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
