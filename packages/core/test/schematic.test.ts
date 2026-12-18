import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSchematicModel, generateSchematicSvg } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));
const example = (n: string) => loadProjectFile(join(root, 'examples', n));

describe('esquema elétrico', () => {
  it('separa potência e comando e liga bobina aos contatos por referência cruzada', () => {
    const p = example('partida-direta-trifasica.project.json');
    const model = buildSchematicModel(p, registry);
    expect(model.sections.map((s) => s.kind)).toEqual(['power', 'control']);
    const control = model.sections[1]!;
    const coil = control.elements.find((e) => e.kind === 'coil')!;
    expect(coil).toBeTruthy();
    // contatos principais do contator estão na potência (folha 1)
    const mains = model.sections[0]!.elements.filter((e) => e.device === coil.device);
    expect(mains.length).toBeGreaterThanOrEqual(3);
    expect(model.sections[0]!.elements.some((e) => e.kind === 'motor')).toBe(true);

    const svg = generateSchematicSvg(p, registry, { date: '2026-12-17' });
    expect(svg).toContain('<svg');
    expect(svg).toContain(`${coil.device}`);
    expect(svg).toContain('→ 1.'); // referência cruzada coil → contatos na folha 1
    expect(svg).toContain('Lista de materiais');
    expect(svg).toContain('Data: 2026-12-17');
  });

  it('é determinístico', () => {
    const p = example('partida-retencao.project.json');
    expect(generateSchematicSvg(p, registry)).toBe(generateSchematicSvg(p, registry));
  });

  it('gera SVG bem formado para todos os exemplos (inclui CLP e expansão)', () => {
    for (const f of readdirSync(join(root, 'examples')).filter((x) => x.endsWith('.project.json'))) {
      const svg = generateSchematicSvg(example(f), registry);
      expect(svg.startsWith('<?xml')).toBe(true);
      expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('undefined');
    }
  });

  it('projeto vazio gera aviso em vez de falhar', () => {
    const svg = generateSchematicSvg({ formatVersion: 1, name: 'Vazio', components: [], wires: [] }, registry);
    expect(svg).toContain('Nenhuma ligação');
  });

  it('desenha o símbolo conforme a dica do manifesto (lâmpada vs bobina)', () => {
    expect(registry.get('pilot-lamp-24vdc-red').schematic?.load).toBe('lamp');
    expect(registry.get('relay-24vdc-1no1nc').schematic).toBeUndefined();
  });

  it('rotula I/O de módulos de expansão com o endereço do programa (numeração contínua)', () => {
    const p = example('clp-modulos-expansao.project.json');
    const io = buildSchematicModel(p, registry)
      .sections.flatMap((s) => s.elements)
      .filter((e) => e.kind === 'io')
      .map((e) => `${e.device}:${e.pins}=${e.text}`);
    // DI8 no slot 1 continua as entradas da CPU (I0..I3); DO8 no slot 2 continua as saídas
    expect(io).toContain('SM1:I0=I4');
    expect(io).toContain('SM2:Q0=Q4');
    expect(io).toContain('SM2:Q1=Q5');
    expect(io).toContain('SM3:AQ0=AQ0');
    expect(io).toContain('PLC1:AI0=AI0');
    // módulo solto (sem CPU) mantém o endereço local
    const loose = structuredClone(p);
    const sm2 = loose.components.find((c) => c.id === 'SM2')!;
    delete sm2.expansionOf;
    delete sm2.slot;
    const looseIo = buildSchematicModel(loose, registry).sections.flatMap((s) => s.elements).map((e) => `${e.device}:${e.pins}=${e.text}`);
    expect(looseIo).toContain('SM2:Q0=Q0');
  });
});
