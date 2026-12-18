import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildSchematicDrawing,
  buildSchematicModel,
  COLUMNS_PER_SHEET,
  encodeDxf,
  generateSchematicDxf,
  generateSchematicSheetsSvg,
  generateSchematicSvg,
  SCHEMATIC_LAYERS,
  type Project,
} from '@quadrolab/core';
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
    expect(svg).toContain(`/${mains[0]!.ref} `); // espelho de contatos da bobina aponta para a folha de potência
    expect(mains[0]!.ref).toMatch(/^1\.\d+$/);
    expect(coil.ref).toMatch(/^2\.\d+$/);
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

/** Quadro sintético largo: S1 alimenta 20 sinaleiros e a bobina de K1; o contato de K1 liga HK. */
function wideProject(lamps = 20): Project {
  const components: Project['components'] = [
    { id: 'G1', type: 'power-supply-24vdc' },
    { id: 'S1', type: 'pushbutton-no' },
  ];
  const wires: Project['wires'] = [{ id: 'w0', from: { component: 'G1', terminal: 'L+' }, to: { component: 'S1', terminal: '13' } }];
  let w = 1;
  const wire = (a: string, ta: string, b: string, tb: string) => wires.push({ id: `w${w++}`, from: { component: a, terminal: ta }, to: { component: b, terminal: tb } });
  for (let i = 1; i <= lamps; i++) {
    components.push({ id: `H${i}`, type: 'pilot-lamp-24vdc-red' });
    wire('S1', '14', `H${i}`, 'X1');
    wire(`H${i}`, 'X2', 'G1', 'M');
  }
  components.push({ id: 'K1', type: 'relay-24vdc-1no1nc' }, { id: 'HK', type: 'pilot-lamp-24vdc-red' });
  wire('S1', '14', 'K1', 'A1');
  wire('K1', 'A2', 'G1', 'M');
  wire('G1', 'L+', 'K1', '13');
  wire('K1', '14', 'HK', 'X1');
  wire('HK', 'X2', 'G1', 'M');
  return { formatVersion: 1, name: 'Quadro largo', components, wires };
}

describe('esquema em várias folhas', () => {
  it('quebra o circuito em folhas A3 de colunas e numera as folhas', () => {
    const m = buildSchematicModel(wideProject(), registry);
    const control = m.sections[0]!;
    expect(control.columns).toBeGreaterThan(COLUMNS_PER_SHEET);
    expect(control.sheets.length).toBe(Math.ceil(control.columns / COLUMNS_PER_SHEET));
    expect(m.sheets.map((s) => s.number)).toEqual(m.sheets.map((_, i) => i + 1));
    expect(m.sheets[0]!.title).toMatch(/\(1\/2\)$/);
    for (const e of control.elements) {
      expect(e.column).toBeGreaterThanOrEqual(1);
      expect(e.column).toBeLessThanOrEqual(COLUMNS_PER_SHEET);
      expect(e.ref).toBe(`${e.sheet}.${e.column}`);
    }
    // a última folha são as listas
    expect(m.sheets[m.sheets.length - 1]!.kind).toBe('lists');
  });

  it('referência cruzada entre folhas: bobina ↔ contato e rede que continua na folha seguinte', () => {
    const p = wideProject();
    const m = buildSchematicModel(p, registry);
    const els = m.sections[0]!.elements;
    const coil = els.find((e) => e.device === 'K1' && e.kind === 'coil')!;
    const contact = els.find((e) => e.device === 'K1' && e.kind === 'contact')!;
    const sheets = generateSchematicSheetsSvg(p, registry);
    const coilSvg = sheets[coil.sheet - 1]!;
    const contactSvg = sheets[contact.sheet - 1]!;
    expect(contact.sheet).not.toBe(coil.sheet);
    expect(coilSvg).toContain(`/${contact.ref} 13-`);
    expect(contactSvg).toContain(`/${coil.ref} A1-A2`);
    // a rede S1:14 atravessa a quebra: seta para a folha 2 na folha 1 e de volta na folha 2
    expect(sheets[0]).toMatch(/→ 2\.\d+/);
    expect(sheets[1]).toMatch(/1\.\d+ ←/);
  });

  it('relé temporizador: a bobina lista o contato comandado pelo timer e o contato aponta para a bobina', () => {
    const p = example('partida-temporizada-termico.project.json');
    const m = buildSchematicModel(p, registry);
    const els = m.sections.flatMap((sec) => sec.elements);
    const coil = els.find((e) => e.device === 'KT1' && e.kind === 'coil')!;
    const contact = els.find((e) => e.device === 'KT1' && e.kind === 'contact' && e.pins === '15-18')!;
    expect(coil).toBeDefined();
    expect(contact).toBeDefined();
    const sheets = generateSchematicSheetsSvg(p, registry);
    expect(sheets[coil.sheet - 1]).toContain(`/${contact.ref} 15-18`);
    expect(sheets[contact.sheet - 1]).toContain(`/${coil.ref} A1-A2`);
  });

  it('cada folha SVG é A3 em mm com moldura e carimbo "Folha n / N"', () => {
    const sheets = generateSchematicSheetsSvg(wideProject(), registry, { date: '2026-12-18', revision: 'B' });
    sheets.forEach((svg, i) => {
      expect(svg).toContain('viewBox="0 0 420 297" width="420mm" height="297mm"');
      expect(svg).toContain(`${i + 1} / ${sheets.length}`);
      expect(svg).toContain('Data: 2026-12-18');
      expect(svg).toContain('Rev.: B');
      expect(svg).toContain('Quadro largo');
    });
  });

  it('listas longas continuam na folha seguinte com cabeçalho repetido', () => {
    const m = buildSchematicModel(wideProject(60), registry);
    expect(m.lists.length).toBeGreaterThan(1);
    const second = m.lists[1]!.lines;
    expect(second[0]).toMatchObject({ kind: 'title', text: 'Lista de fios (continuação)' });
    expect(second[1]).toMatchObject({ kind: 'header', table: 'wires' });
    const wires = m.lists.flatMap((l) => l.lines).filter((l) => l.kind === 'wire');
    expect(wires.length).toBe(wideProject(60).wires.length);
  });
});

describe('folha do CLP', () => {
  it('lista os bornes da CPU e dos módulos com endereço global, ligação e referência', () => {
    const m = buildSchematicModel(example('clp-modulos-expansao.project.json'), registry);
    const plcSheet = m.sheets.find((s) => s.kind === 'plc')!;
    expect(plcSheet.title).toBe('Folha de I/O — PLC1');
    const plc = m.plcs[0]!;
    expect(plc.sheets).toEqual([plcSheet.number]);
    expect(plc.modules.map((x) => `${x.id}@${x.slot}:${x.ranges.join(',')}`)).toEqual(['PLC1@0:I0–I3,Q0–Q3,AI0–AI1', 'SM1@1:I4–I11', 'SM2@2:Q4–Q11', 'SM3@3:AQ0–AQ1']);
    const i4 = plc.inputs.find((p) => p.address === 'I4')!;
    expect(i4).toMatchObject({ component: 'SM1', terminal: 'I0', slot: 1, connections: ['S1:14'] });
    expect(i4.ref).toMatch(/^1\.\d+$/);
    expect(plc.inputs.find((p) => p.address === 'I5')).toMatchObject({ connections: [], description: 'reserva' });
    expect(plc.outputs.find((p) => p.address === 'Q4')).toMatchObject({ component: 'SM2', terminal: 'Q0', connections: ['H1:X1'] });
    expect(plc.outputs.find((p) => p.address === 'AQ0')!.signal).toBe('0–10 V');
    const svg = generateSchematicSheetsSvg(example('clp-modulos-expansao.project.json'), registry)[plcSheet.number - 1]!;
    expect(svg).toContain('Entradas');
    expect(svg).toContain('Saídas');
    expect(svg).toContain('SM1:I0');
  });

  it('pode ser omitida e não aparece em projeto sem CLP', () => {
    expect(buildSchematicModel(example('clp-modulos-expansao.project.json'), registry, { plcSheets: false }).sheets.some((s) => s.kind === 'plc')).toBe(false);
    expect(buildSchematicModel(example('partida-retencao.project.json'), registry).plcs).toEqual([]);
  });
});

describe('DXF', () => {
  /** Pares (código, valor) do arquivo. */
  const pairs = (dxf: string) => {
    const lines = dxf.split('\r\n');
    const out: [number, string][] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i]!.trim()), lines[i + 1]!]);
    return out;
  };
  const sections = (dxf: string) => {
    const ps = pairs(dxf);
    return ps.flatMap(([c, v], i) => (c === 0 && v === 'SECTION' ? [ps[i + 1]![1]] : []));
  };
  const entities = (dxf: string) => {
    const ps = pairs(dxf);
    const start = ps.findIndex(([c, v]) => c === 2 && v === 'ENTITIES');
    const count: Record<string, number> = {};
    for (let i = start + 1; i < ps.length && !(ps[i]![0] === 0 && ps[i]![1] === 'ENDSEC'); i++) if (ps[i]![0] === 0) count[ps[i]![1]] = (count[ps[i]![1]] ?? 0) + 1;
    return count;
  };

  it('tem a estrutura do DXF R2000 com unidades em mm, camadas e EOF', () => {
    const dxf = generateSchematicDxf(example('partida-direta-trifasica.project.json'), registry, { date: '2026-12-18' });
    expect(sections(dxf)).toEqual(['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
    expect(dxf).toContain('$ACADVER\r\n  1\r\nAC1015');
    expect(dxf).toContain('$INSUNITS\r\n 70\r\n4');
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
    for (const l of SCHEMATIC_LAYERS) expect(dxf).toContain(`  2\r\n${l}\r\n 70`);
    expect(dxf).not.toContain('NaN');
    expect(dxf).not.toContain('undefined');
  });

  it('gera uma entidade por primitiva do desenho, com as folhas lado a lado', () => {
    const p = example('clp-modulos-expansao.project.json');
    const drawing = buildSchematicDrawing(p, registry);
    const shapes = drawing.sheets.flatMap((s) => s.shapes);
    const want = {
      LINE: shapes.filter((s) => s.t === 'line').length,
      TEXT: shapes.filter((s) => s.t === 'text').length,
      CIRCLE: shapes.filter((s) => s.t === 'circle' && !s.filled).length,
      LWPOLYLINE: shapes.filter((s) => s.t === 'rect' || (s.t === 'circle' && s.filled)).length,
    };
    expect(entities(generateSchematicDxf(p, registry))).toEqual(want);
    expect(generateSchematicDxf(p, registry)).toContain(`$EXTMAX\r\n 10\r\n${drawing.sheets.length * 420 + (drawing.sheets.length - 1) * 30}.0`);
  });

  it('é determinístico e grava em Windows-1252 (acentos em 1 byte)', () => {
    const p = example('partida-retencao.project.json');
    const dxf = generateSchematicDxf(p, registry);
    expect(dxf).toBe(generateSchematicDxf(p, registry));
    expect(dxf).toContain('Circuito de comando');
    const bytes = encodeDxf('elétrico — ação');
    expect([...bytes]).toEqual([0x65, 0x6c, 0xe9, 0x74, 0x72, 0x69, 0x63, 0x6f, 0x20, 0x97, 0x20, 0x61, 0xe7, 0xe3, 0x6f]);
    expect(encodeDxf(dxf).length).toBe([...dxf].length);
  });

  it('funciona para todos os exemplos', () => {
    for (const f of readdirSync(join(root, 'examples')).filter((x) => x.endsWith('.project.json'))) {
      const dxf = generateSchematicDxf(example(f), registry);
      expect(sections(dxf)).toHaveLength(6);
      expect(dxf).not.toContain('NaN');
      expect(dxf).not.toContain('→'); // setas viram ASCII
    }
  });
});
