/**
 * Esquema elétrico em DXF (ASCII, AutoCAD 2000 / AC1015), sem biblioteca.
 *
 * Lê o mesmo desenho das folhas SVG (`buildSchematicDrawing`) — primitivas em mm — e escreve
 * LINE, CIRCLE, LWPOLYLINE e TEXT no espaço do modelo. Unidades em milímetros ($INSUNITS = 4).
 * As folhas A3 ficam lado a lado, da esquerda para a direita, com 30 mm entre elas.
 *
 * Por que R2000 e não R12: o R12 não tem como declarar a unidade ($INSUNITS/$MEASUREMENT só
 * existem a partir do R2000) nem espessura de linha por entidade. Codificação: Windows-1252
 * ($DWGCODEPAGE = ANSI_1252), como o próprio AutoCAD grava R2000 — salve com {@link encodeDxf}.
 * Caracteres fora dessa página usam o escape `\U+XXXX`.
 */
import type { Project } from './types';
import type { SchematicOptions, SchematicRegistry } from './schematic';
import { buildSchematicDrawing, SCHEMATIC_LAYERS, type SchematicDrawing, type SchematicLayer } from './schematic-sheets';

/** Cor ACI de cada camada (7 = preto/branco conforme o fundo). */
const LAYER_ACI: Record<SchematicLayer, number> = {
  MOLDURA: 8,
  BARRAMENTOS: 1,
  FIOS: 7,
  SIMBOLOS: 7,
  TEXTOS: 7,
  REFERENCIAS: 5,
  TABELAS: 8,
};
/** Espessura padrão da camada, em centésimos de mm. */
const LAYER_LW: Record<SchematicLayer, number> = {
  MOLDURA: 35,
  BARRAMENTOS: 50,
  FIOS: 25,
  SIMBOLOS: 30,
  TEXTOS: 18,
  REFERENCIAS: 18,
  TABELAS: 13,
};
const VALID_LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
const lineweight = (mm: number) => VALID_LW.reduce((best, v) => (Math.abs(v - mm * 100) < Math.abs(best - mm * 100) ? v : best), 25);

/** Distância entre folhas no espaço do modelo (mm). */
export const DXF_SHEET_GAP = 30;

/** Bloco 0x80–0x9F do Windows-1252 (o resto de 0xA0–0xFF coincide com o Latin-1). */
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};
const cp1252 = (c: number) => (c < 0x80 || (c >= 0xa0 && c <= 0xff) ? c : CP1252_HIGH[c]);
/** Setas viram ASCII (mais legível em qualquer CAD do que o escape). */
const ARROWS: Record<string, string> = { '→': '->', '←': '<-', '↔': '<->' };

/**
 * Texto do DXF: caracteres do Windows-1252 ficam como estão (o arquivo é gravado nessa
 * codificação, ver {@link encodeDxf}); o resto vira o escape `\U+XXXX` do AutoCAD.
 */
function encodeText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ARROWS[ch]) out += ARROWS[ch];
    else if (c < 32) out += ' ';
    else if (cp1252(c) !== undefined) out += ch;
    else if (c <= 0xffff) out += `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
    else out += '?';
  }
  return out;
}

/**
 * Bytes do arquivo DXF em Windows-1252 ($DWGCODEPAGE = ANSI_1252), como o AutoCAD grava DXF
 * R2000. Use isto para salvar: gravar a string em UTF-8 quebraria os acentos.
 */
export function encodeDxf(dxf: string): Uint8Array {
  const out = new Uint8Array(dxf.length);
  let n = 0;
  for (const ch of dxf) out[n++] = cp1252(ch.codePointAt(0)!) ?? 0x3f;
  return out.slice(0, n);
}

const num = (v: number) => {
  const r = Math.round(v * 10000) / 10000;
  const s = String(r === 0 ? 0 : r);
  return s.includes('.') || s.includes('e') ? s : `${s}.0`;
};

/** Códigos de grupo inteiros (o resto dos numéricos é ponto flutuante). */
const isIntCode = (c: number) => (c >= 60 && c <= 99) || (c >= 170 && c <= 179) || (c >= 270 && c <= 299) || (c >= 370 && c <= 389) || (c >= 400 && c <= 409) || (c >= 1060 && c <= 1071);

export function drawingToDxf(d: SchematicDrawing): string {
  let next = 0x20;
  const handle = () => (next++).toString(16).toUpperCase();
  const tag = (out: string[], code: number, value: string | number) => {
    out.push(String(code).padStart(3, ' '), typeof value === 'number' ? (isIntCode(code) ? String(Math.round(value)) : num(value)) : value);
  };

  // handles fixos das tabelas e objetos
  const H = {
    vportT: handle(), ltypeT: handle(), layerT: handle(), styleT: handle(), viewT: handle(), ucsT: handle(), appidT: handle(), dimT: handle(), brT: handle(),
    msBR: handle(), psBR: handle(), root: handle(), groups: handle(), layouts: handle(), modelLayout: handle(), paperLayout: handle(),
  };

  const totalW = d.sheets.length * d.width + (d.sheets.length - 1) * DXF_SHEET_GAP;

  /* ---------------- TABLES ---------------- */
  const tables: string[] = [];
  const T = (code: number, v: string | number) => tag(tables, code, v);
  const table = (name: string, h: string, count: number, body: () => void, dim = false) => {
    T(0, 'TABLE'); T(2, name); T(5, h); T(330, '0'); T(100, 'AcDbSymbolTable'); T(70, count);
    if (dim) T(100, 'AcDbDimStyleTable');
    body();
    T(0, 'ENDTAB');
  };
  const record = (type: string, sub: string, owner: string, handleCode = 5) => {
    T(0, type); T(handleCode, handle()); T(330, owner); T(100, 'AcDbSymbolTableRecord'); T(100, sub);
  };
  table('VPORT', H.vportT, 1, () => {
    record('VPORT', 'AcDbViewportTableRecord', H.vportT);
    T(2, '*Active'); T(70, 0); T(10, 0); T(20, 0); T(11, 1); T(21, 1);
    T(12, totalW / 2); T(22, d.height / 2); T(13, 0); T(23, 0); T(14, 10); T(24, 10); T(15, 10); T(25, 10);
    T(16, 0); T(26, 0); T(36, 1); T(17, 0); T(27, 0); T(37, 0);
    T(40, d.height * 1.1); T(41, Math.max(1, totalW / d.height)); T(42, 50); T(43, 0); T(44, 0); T(50, 0); T(51, 0);
    T(71, 0); T(72, 1000); T(73, 1); T(74, 3); T(75, 0); T(76, 0); T(77, 0); T(78, 0);
  });
  table('LTYPE', H.ltypeT, 4, () => {
    for (const name of ['ByBlock', 'ByLayer', 'Continuous']) {
      record('LTYPE', 'AcDbLinetypeTableRecord', H.ltypeT);
      T(2, name); T(70, 0); T(3, name === 'Continuous' ? 'Solid line' : ''); T(72, 65); T(73, 0); T(40, 0);
    }
    record('LTYPE', 'AcDbLinetypeTableRecord', H.ltypeT);
    T(2, 'DASHED'); T(70, 0); T(3, 'Tracejado __ __ __'); T(72, 65); T(73, 2); T(40, 2); T(49, 1.2); T(74, 0); T(49, -0.8); T(74, 0);
  });
  table('LAYER', H.layerT, SCHEMATIC_LAYERS.length + 1, () => {
    record('LAYER', 'AcDbLayerTableRecord', H.layerT);
    T(2, '0'); T(70, 0); T(62, 7); T(6, 'Continuous'); T(370, -3);
    for (const l of SCHEMATIC_LAYERS) {
      record('LAYER', 'AcDbLayerTableRecord', H.layerT);
      T(2, l); T(70, 0); T(62, LAYER_ACI[l]); T(6, 'Continuous'); T(370, LAYER_LW[l]);
    }
  });
  table('STYLE', H.styleT, 2, () => {
    for (const [name, font] of [['Standard', 'arial.ttf'], ['NEGRITO', 'arialbd.ttf']] as const) {
      record('STYLE', 'AcDbTextStyleTableRecord', H.styleT);
      T(2, name); T(70, 0); T(40, 0); T(41, 1); T(50, 0); T(71, 0); T(42, 2.5); T(3, font); T(4, '');
    }
  });
  table('VIEW', H.viewT, 0, () => undefined);
  table('UCS', H.ucsT, 0, () => undefined);
  table('APPID', H.appidT, 1, () => {
    record('APPID', 'AcDbRegAppTableRecord', H.appidT);
    T(2, 'ACAD'); T(70, 0);
  });
  table('DIMSTYLE', H.dimT, 1, () => {
    record('DIMSTYLE', 'AcDbDimStyleTableRecord', H.dimT, 105);
    T(2, 'Standard'); T(70, 0); T(3, ''); T(4, ''); T(40, 1); T(41, 2.5); T(42, 0.625); T(43, 3.75); T(44, 1.25);
    T(140, 2.5); T(141, 2.5); T(147, 0.625); T(77, 1); T(78, 8); T(271, 2); T(272, 2);
  }, true);
  table('BLOCK_RECORD', H.brT, 2, () => {
    T(0, 'BLOCK_RECORD'); T(5, H.msBR); T(330, H.brT); T(100, 'AcDbSymbolTableRecord'); T(100, 'AcDbBlockTableRecord'); T(2, '*Model_Space'); T(340, H.modelLayout);
    T(0, 'BLOCK_RECORD'); T(5, H.psBR); T(330, H.brT); T(100, 'AcDbSymbolTableRecord'); T(100, 'AcDbBlockTableRecord'); T(2, '*Paper_Space'); T(340, H.paperLayout);
  });

  /* ---------------- BLOCKS ---------------- */
  const blocks: string[] = [];
  const B = (code: number, v: string | number) => tag(blocks, code, v);
  for (const [br, name] of [[H.msBR, '*Model_Space'], [H.psBR, '*Paper_Space']] as const) {
    B(0, 'BLOCK'); B(5, handle()); B(330, br); B(100, 'AcDbEntity'); B(8, '0'); B(100, 'AcDbBlockBegin'); B(2, name); B(70, 0); B(10, 0); B(20, 0); B(30, 0); B(3, name); B(1, '');
    B(0, 'ENDBLK'); B(5, handle()); B(330, br); B(100, 'AcDbEntity'); B(8, '0'); B(100, 'AcDbBlockEnd');
  }

  /* ---------------- ENTITIES ---------------- */
  const ents: string[] = [];
  const E = (code: number, v: string | number) => tag(ents, code, v);
  const head = (type: string, layer: SchematicLayer, o: { dash?: boolean; lw?: number; color?: number } = {}) => {
    E(0, type); E(5, handle()); E(330, H.msBR); E(100, 'AcDbEntity'); E(8, layer);
    if (o.dash) E(6, 'DASHED');
    if (o.color !== undefined) E(62, o.color);
    if (o.lw !== undefined) E(370, o.lw);
  };
  d.sheets.forEach((sheet, i) => {
    const ox = i * (d.width + DXF_SHEET_GAP);
    const X = (x: number) => ox + x;
    const Y = (y: number) => d.height - y;
    for (const s of sheet.shapes) {
      switch (s.t) {
        case 'line':
          head('LINE', s.layer, { ...(s.dash ? { dash: true } : {}), ...(s.w !== undefined ? { lw: lineweight(s.w) } : {}) });
          E(100, 'AcDbLine'); E(10, X(s.x1)); E(20, Y(s.y1)); E(30, 0); E(11, X(s.x2)); E(21, Y(s.y2)); E(31, 0);
          break;
        case 'rect':
          head('LWPOLYLINE', s.layer, { ...(s.dash ? { dash: true } : {}), ...(s.lw !== undefined ? { lw: lineweight(s.lw) } : {}) });
          E(100, 'AcDbPolyline'); E(90, 4); E(70, 1); E(43, 0);
          for (const [px, py] of [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]] as const) {
            E(10, X(px)); E(20, Y(py));
          }
          break;
        case 'circle':
          if (s.filled) {
            // ponto de junção cheio: polilinha de dois arcos com largura = raio (como DONUT)
            head('LWPOLYLINE', s.layer);
            E(100, 'AcDbPolyline'); E(90, 2); E(70, 1); E(43, s.r);
            E(10, X(s.cx - s.r / 2)); E(20, Y(s.cy)); E(42, 1);
            E(10, X(s.cx + s.r / 2)); E(20, Y(s.cy)); E(42, 1);
          } else {
            head('CIRCLE', s.layer);
            E(100, 'AcDbCircle'); E(10, X(s.cx)); E(20, Y(s.cy)); E(30, 0); E(40, s.r);
          }
          break;
        case 'text': {
          head('TEXT', s.layer, s.muted ? { color: 8 } : {});
          const align = s.anchor === 'middle' ? 1 : s.anchor === 'end' ? 2 : 0;
          E(100, 'AcDbText'); E(10, X(s.x)); E(20, Y(s.y)); E(30, 0); E(40, s.h); E(1, encodeText(s.s)); E(7, s.bold ? 'NEGRITO' : 'Standard');
          if (align) {
            E(72, align); E(11, X(s.x)); E(21, Y(s.y)); E(31, 0);
          }
          E(100, 'AcDbText');
          break;
        }
      }
    }
  });

  /* ---------------- OBJECTS ---------------- */
  const objs: string[] = [];
  const O = (code: number, v: string | number) => tag(objs, code, v);
  O(0, 'DICTIONARY'); O(5, H.root); O(330, '0'); O(100, 'AcDbDictionary'); O(281, 1);
  O(3, 'ACAD_GROUP'); O(350, H.groups); O(3, 'ACAD_LAYOUT'); O(350, H.layouts);
  O(0, 'DICTIONARY'); O(5, H.groups); O(330, H.root); O(100, 'AcDbDictionary'); O(281, 1);
  O(0, 'DICTIONARY'); O(5, H.layouts); O(330, H.root); O(100, 'AcDbDictionary'); O(281, 1);
  O(3, 'Model'); O(350, H.modelLayout); O(3, 'Layout1'); O(350, H.paperLayout);
  const layout = (h: string, name: string, br: string, flags: number, order: number) => {
    O(0, 'LAYOUT'); O(5, h); O(330, H.layouts);
    O(100, 'AcDbPlotSettings'); O(1, ''); O(4, 'ISO_A3_(420.00_x_297.00_MM)'); O(6, '');
    O(40, 7.5); O(41, 20); O(42, 7.5); O(43, 20); O(44, 420); O(45, 297); O(46, 0); O(47, 0); O(48, 0); O(49, 0);
    O(140, 0); O(141, 0); O(142, 1); O(143, 1); O(70, flags); O(72, 1); O(73, 0); O(74, 5); O(7, ''); O(75, 16); O(147, 1); O(148, 0); O(149, 0);
    O(100, 'AcDbLayout'); O(1, name); O(70, 1); O(71, order);
    O(10, 0); O(20, 0); O(11, 420); O(21, 297); O(12, 0); O(22, 0); O(32, 0);
    O(14, 0); O(24, 0); O(34, 0); O(15, totalW); O(25, d.height); O(35, 0);
    O(146, 0); O(13, 0); O(23, 0); O(33, 0); O(16, 1); O(26, 0); O(36, 0); O(17, 0); O(27, 1); O(37, 0); O(76, 1);
    O(330, br);
  };
  layout(H.modelLayout, 'Model', H.msBR, 1024, 0);
  layout(H.paperLayout, 'Layout1', H.psBR, 0, 1);

  /* ---------------- HEADER ---------------- */
  const hdr: string[] = [];
  const V = (name: string, ...pairs: [number, string | number][]) => {
    tag(hdr, 9, name);
    for (const [c, v] of pairs) tag(hdr, c, v);
  };
  V('$ACADVER', [1, 'AC1015']);
  V('$DWGCODEPAGE', [3, 'ANSI_1252']);
  V('$INSBASE', [10, 0], [20, 0], [30, 0]);
  V('$EXTMIN', [10, 0], [20, 0], [30, 0]);
  V('$EXTMAX', [10, totalW], [20, d.height], [30, 0]);
  V('$LIMMIN', [10, 0], [20, 0]);
  V('$LIMMAX', [10, totalW], [20, d.height]);
  V('$LTSCALE', [40, 1]);
  V('$TEXTSTYLE', [7, 'Standard']);
  V('$CLAYER', [8, '0']);
  V('$LUNITS', [70, 2]);
  V('$LUPREC', [70, 2]);
  V('$INSUNITS', [70, 4]);
  V('$MEASUREMENT', [70, 1]);
  V('$LWDISPLAY', [290, 1]);
  V('$HANDSEED', [5, (next + 1).toString(16).toUpperCase()]);

  const out: string[] = [];
  const S = (code: number, v: string | number) => tag(out, code, v);
  const section = (name: string, body: string[]) => {
    S(0, 'SECTION'); S(2, name);
    out.push(...body);
    S(0, 'ENDSEC');
  };
  section('HEADER', hdr);
  const classes: string[] = [];
  for (const [c, v] of [[0, 'CLASS'], [1, 'LAYOUT'], [2, 'AcDbLayout'], [3, 'ObjectDBX Classes'], [90, 0], [280, 0], [281, 0]] as const) tag(classes, c, v);
  section('CLASSES', classes);
  section('TABLES', tables);
  section('BLOCKS', blocks);
  section('ENTITIES', ents);
  section('OBJECTS', objs);
  S(0, 'EOF');
  return `${out.join('\r\n')}\r\n`;
}

/** Esquema completo (todas as folhas, lado a lado) em DXF R2000, unidades em mm. */
export function generateSchematicDxf(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): string {
  return drawingToDxf(buildSchematicDrawing(project, registry, options));
}
