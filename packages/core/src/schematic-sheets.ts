/**
 * Desenho do esquema em folhas A3 (paisagem, mm, origem no canto superior esquerdo, y para baixo).
 *
 * O desenho é uma lista de primitivas (linha, retângulo, círculo, texto) por folha, cada uma numa
 * camada. Os formatos de saída (SVG aqui, DXF em `schematic-dxf.ts`) só traduzem as primitivas.
 */
import {
  COLUMNS_PER_SHEET,
  LIST_LINES_PER_SHEET,
  PLC_ROWS_PER_SHEET,
  layoutSchematic,
  type BuiltElement,
  type SchematicModel,
  type SchematicOptions,
  type SchematicPage,
  type SchematicPlcPoint,
  type SchematicRegistry,
} from './schematic';
import type { Project } from './types';

export type SchematicLayer = 'MOLDURA' | 'BARRAMENTOS' | 'FIOS' | 'SIMBOLOS' | 'TEXTOS' | 'REFERENCIAS' | 'TABELAS';
export const SCHEMATIC_LAYERS: SchematicLayer[] = ['MOLDURA', 'BARRAMENTOS', 'FIOS', 'SIMBOLOS', 'TEXTOS', 'REFERENCIAS', 'TABELAS'];

export type SchematicShape =
  | { t: 'line'; layer: SchematicLayer; x1: number; y1: number; x2: number; y2: number; w?: number; dash?: boolean }
  | { t: 'rect'; layer: SchematicLayer; x: number; y: number; w: number; h: number; lw?: number; dash?: boolean; fill?: string }
  | { t: 'circle'; layer: SchematicLayer; cx: number; cy: number; r: number; filled?: boolean }
  | { t: 'text'; layer: SchematicLayer; x: number; y: number; s: string; h: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; muted?: boolean };

export interface SchematicSheet {
  number: number;
  kind: SchematicPage['kind'];
  title: string;
  shapes: SchematicShape[];
}

export interface SchematicDrawing {
  /** Folha A3 paisagem em mm. */
  width: number;
  height: number;
  projectName: string;
  model: SchematicModel;
  sheets: SchematicSheet[];
}

/* ------------------------------ geometria da folha (mm) ------------------------------ */

export const SHEET_W = 420;
export const SHEET_H = 297;
const M = 10; // margem até a moldura
const HEAD = 7; // faixa de numeração de colunas
const TB_H = 24; // carimbo
const TB_Y = SHEET_H - M - TB_H; // 263
const X0 = SHEET_W - M - COLUMNS_PER_SHEET * 26; // início das colunas (46)
const CW = 26; // largura da coluna
const Y_FIRST = 36; // primeiro barramento
const Y_LAST = TB_Y - 10; // último nível disponível
const TXT = 2.5; // altura de texto padrão
// largura média de caractere (Arial) para altura de maiúscula h — corpo da fonte ≈ 1,4·h
const charW = (h: number) => h * 0.66;
const fit = (s: string, width: number, h: number, bold = false) => {
  const max = Math.max(3, Math.floor(width / (charW(h) * (bold ? 1.12 : 1))));
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

class Pen {
  shapes: SchematicShape[] = [];
  constructor(private layer: SchematicLayer = 'SIMBOLOS') {}
  on(layer: SchematicLayer) {
    this.layer = layer;
    return this;
  }
  line(x1: number, y1: number, x2: number, y2: number, o: { w?: number; dash?: boolean } = {}) {
    this.shapes.push({ t: 'line', layer: this.layer, x1, y1, x2, y2, ...o });
  }
  rect(x: number, y: number, w: number, h: number, o: { lw?: number; dash?: boolean; fill?: string } = {}) {
    this.shapes.push({ t: 'rect', layer: this.layer, x, y, w, h, ...o });
  }
  circle(cx: number, cy: number, r: number, filled = false) {
    this.shapes.push({ t: 'circle', layer: this.layer, cx, cy, r, ...(filled ? { filled } : {}) });
  }
  text(x: number, y: number, s: string, o: { h?: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; muted?: boolean } = {}) {
    if (!s) return;
    this.shapes.push({ t: 'text', layer: this.layer, x, y, s, h: o.h ?? TXT, ...(o.anchor ? { anchor: o.anchor } : {}), ...(o.bold ? { bold: true } : {}), ...(o.muted ? { muted: true } : {}) });
  }
}

/** Moldura, faixa de colunas (folhas de circuito) e carimbo. */
function frame(p: Pen, page: SchematicPage, total: number, projectName: string, options: SchematicOptions) {
  p.on('MOLDURA');
  p.rect(M, M, SHEET_W - 2 * M, SHEET_H - 2 * M, { lw: 0.5 });
  if (page.kind === 'circuit') {
    p.line(M, M + HEAD, SHEET_W - M, M + HEAD);
    for (let c = 0; c <= COLUMNS_PER_SHEET; c++) p.line(X0 + c * CW, M, X0 + c * CW, M + HEAD);
    for (let c = 0; c < COLUMNS_PER_SHEET; c++) p.text(X0 + c * CW + CW / 2, M + HEAD - 2, String(c + 1), { h: 3, anchor: 'middle' });
  }
  // carimbo: projeto | título da folha | data/autor/rev. | folha
  const y = TB_Y;
  p.line(M, y, SHEET_W - M, y, { w: 0.5 });
  for (const x of [170, 300, 360]) p.line(x, y, x, SHEET_H - M);
  p.text(M + 3, y + 9, fit(projectName, 152, 4.5, true), { h: 4.5, bold: true });
  p.text(M + 3, y + 17, 'Esquema elétrico · QuadroLab', { h: TXT, muted: true });
  p.text(173, y + 6, 'Folha', { h: 2, muted: true });
  p.text(173, y + 14, fit(page.title, 124, 3.2, true), { h: 3.2, bold: true });
  p.text(303, y + 7, `Data: ${options.date ?? '—'}`, { h: TXT });
  p.text(303, y + 13.5, `Autor: ${fit(options.author ?? '—', 45, TXT)}`, { h: TXT });
  p.text(303, y + 20, `Rev.: ${options.revision ?? '0'}`, { h: TXT });
  p.text(363, y + 6, 'Folha', { h: 2, muted: true });
  p.text(385, y + 17, `${page.number} / ${total}`, { h: 6, bold: true, anchor: 'middle' });
}

/* ------------------------------ circuito ------------------------------ */

/** Símbolo vertical centrado em (x, yc), ocupando yc±5. */
function symbol(p: Pen, e: BuiltElement, x: number, yc: number, xs: number[]) {
  p.on('SIMBOLOS');
  switch (e.kind) {
    case 'contact': {
      p.line(x, yc - 5, x, yc - 3);
      p.line(x, yc + 3, x, yc + 5);
      p.line(x, yc + 3, x - 2.5, yc - 3);
      if (e.nc) p.line(x - 2.5, yc - 3, x, yc - 3);
      const mx = x - 1.25;
      const act = e.actuator;
      if (act === 'push' || act === 'estop') {
        p.line(mx, yc, mx + 5, yc, { dash: true });
        p.line(mx + 5, yc - 1.25, mx + 5, yc + 1.25);
        if (act === 'estop') p.circle(mx + 5, yc, 1.25);
      } else if (act === 'selector' || act === 'switch') {
        p.line(mx, yc, mx + 5, yc, { dash: true });
        p.line(mx + 5, yc, mx + 5, yc - 1.5);
      } else if (act === 'breaker') {
        p.line(x - 3.5, yc - 4, x - 1.5, yc - 2);
        p.line(x - 3.5, yc - 2, x - 1.5, yc - 4);
      } else if (act === 'thermal') {
        p.line(mx, yc, mx + 3.5, yc);
        p.line(mx + 3.5, yc, mx + 3.5, yc + 1.5);
        p.line(mx + 3.5, yc + 1.5, mx + 5, yc + 1.5);
      }
      break;
    }
    case 'coil':
      p.line(x, yc - 5, x, yc - 3.5);
      p.line(x, yc + 3.5, x, yc + 5);
      p.rect(x - 3.25, yc - 3.5, 6.5, 7, { fill: '#fff' });
      break;
    case 'lamp':
      p.line(x, yc - 5, x, yc - 3.25);
      p.line(x, yc + 3.25, x, yc + 5);
      p.circle(x, yc, 3.25);
      p.line(x - 2.3, yc - 2.3, x + 2.3, yc + 2.3);
      p.line(x - 2.3, yc + 2.3, x + 2.3, yc - 2.3);
      break;
    case 'load':
      p.line(x, yc - 5, x, yc - 2.5);
      p.line(x, yc + 2.5, x, yc + 5);
      p.rect(x - 2, yc - 2.5, 4, 5, { fill: '#fff' });
      break;
    case 'io':
      p.line(x, yc - 5, x, yc - 4);
      p.line(x, yc + 4, x, yc + 5);
      p.rect(x - 4.5, yc - 4, 9, 8, { dash: true, fill: '#eef3f8' });
      p.on('TEXTOS').text(x, yc + 0.9, e.text ?? '', { h: 2.5, anchor: 'middle', bold: true });
      break;
    case 'signal':
    case 'meter':
      p.line(x, yc - 5, x, yc - 3.25);
      p.line(x, yc + 3.25, x, yc + 5);
      p.circle(x, yc, 3.25);
      p.on('TEXTOS').text(x, yc + 0.9, e.text ?? '', { h: 2.2, anchor: 'middle' });
      break;
    case 'motor': {
      const x0 = Math.min(...xs) - 7.5;
      const x1 = Math.max(...xs) + 7.5;
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      p.rect(x0, yc - 5.5, x1 - x0, 13, { fill: '#fff' });
      p.circle(cx, yc + 1, 5);
      p.on('TEXTOS').text(cx, yc + 1.3, 'M', { h: 3.2, bold: true, anchor: 'middle' });
      p.text(cx, yc + 4.4, '3~', { h: 2.2, anchor: 'middle' });
      break;
    }
  }
}

function circuitSheet(
  p: Pen,
  page: SchematicPage,
  built: ReturnType<typeof layoutSchematic>['built'],
  sheetOfCol: (section: number, col: number) => { sheet: number; pcol: number },
  ioSheet: Map<string, number>,
) {
  if (page.section === undefined) {
    p.on('TEXTOS').text(X0, Y_FIRST, 'Nenhuma ligação encontrada no projeto — conecte os componentes na bancada para gerar o esquema.', { h: 3.5 });
    return;
  }
  const s = built.sections[page.section]!;
  const from = page.from!;
  const to = page.to!;
  const rowH = Math.min(28, (Y_LAST - Y_FIRST) / Math.max(s.maxLevel, 1));
  const yOf = (l: number) => Y_FIRST + l * rowH;
  const colX = (c: number) => X0 + (c - from) * CW + CW / 2;
  const inPage = (c: number) => c >= from && c < to;
  const right = X0 + (to - from) * CW;

  p.on('TEXTOS').text(M + 3, M + HEAD + 6, s.title, { h: 3.5, bold: true });

  // cada net → colunas que toca (no circuito inteiro)
  const touches = new Map<string, Set<number>>();
  const touch = (n: string, c: number) => {
    if (!touches.has(n)) touches.set(n, new Set());
    touches.get(n)!.add(c);
  };
  for (const e of s.elems) {
    e.top.forEach((n, k) => touch(n, e.cols[k] ?? e.col));
    e.bottom.forEach((n, k) => touch(n, e.cols[k] ?? e.col));
  }
  const railNames = new Map<string, string>();
  const phaseRails = new Set<string>();
  for (const src of s.sources) {
    for (const r of src.rails) {
      railNames.set(r.net, r.name);
      if (src.threePhase) phaseRails.add(r.net);
    }
  }
  // barramentos diferentes no mesmo nível (ex.: 24 V e 5 V) ganham linhas próprias, 6 mm abaixo
  const railOffset = new Map<string, number>();
  const perLevel = new Map<number, number>();
  for (const n of railNames.keys()) {
    const l = s.levels.get(n);
    if (l === undefined || phaseRails.has(n) || railOffset.has(n)) continue;
    const k = perLevel.get(l) ?? 0;
    perLevel.set(l, k + 1);
    railOffset.set(n, k * 6);
  }
  const yNet = (n: string | undefined, fallback: number) => (n === undefined ? fallback : yOf(s.levels.get(n) ?? 0) + (railOffset.get(n) ?? 0));
  for (const [n, colsSet] of [...touches].sort(([a], [b]) => a.localeCompare(b))) {
    const l = s.levels.get(n);
    if (l === undefined) continue;
    const all = [...colsSet].sort((a, b) => a - b);
    const here = all.filter(inPage);
    const y = yNet(n, yOf(l));
    // fases L1/L2/L3 ficam em trilhas separadas: sem barramento comum (evita parecer curto)
    if (phaseRails.has(n)) {
      p.on('BARRAMENTOS');
      for (const c of here) {
        p.circle(colX(c), y, 0.8);
        p.on('TEXTOS').text(colX(c) + 1.5, y - 1.5, railNames.get(n)!, { h: 3, bold: true });
        p.on('BARRAMENTOS');
      }
      continue;
    }
    if (railNames.has(n)) {
      p.on('BARRAMENTOS').line(X0 - 6, y, right, y, { w: 0.5 });
      if (here.length > 1) for (const c of here) p.circle(colX(c), y, 0.65, true);
      continue;
    }
    if (!here.length) continue;
    // net comum entre colunas; se continua em outra folha, segue até a borda com referência
    const before = all.filter((c) => c < from);
    const after = all.filter((c) => c >= to);
    const xa = before.length ? X0 : colX(here[0]!);
    const xb = after.length ? right : colX(here[here.length - 1]!);
    p.on('FIOS');
    if (xb > xa) p.line(xa, y, xb, y);
    if (here.length + (before.length ? 1 : 0) + (after.length ? 1 : 0) > 1) for (const c of here) p.circle(colX(c), y, 0.65, true);
    p.on('REFERENCIAS');
    if (before.length) {
      const t = sheetOfCol(page.section, before[before.length - 1]!);
      p.text(X0 - 1, y - 1, `${t.sheet}.${t.pcol + 1} ←`, { h: 2.2, anchor: 'end' });
    }
    if (after.length) {
      const t = sheetOfCol(page.section, after[0]!);
      p.text(right - 1, y - 1, `→ ${t.sheet}.${t.pcol + 1}`, { h: 2.2, anchor: 'end' });
    }
  }
  for (const [n, name] of railNames) {
    if (phaseRails.has(n)) continue;
    const l = s.levels.get(n);
    if (l === undefined) continue;
    const src = s.sources.find((q) => q.rails.some((r) => r.net === n))!;
    const y = yNet(n, yOf(l));
    p.on('TEXTOS').text(M + 3, y - 0.8, fit(name, 16, 2.8, true), { h: 2.8, bold: true });
    p.text(M + 20, y - 0.8, fit(src.device, X0 - M - 26, 2.2), { h: 2.2, muted: true });
  }

  // referências cruzadas por dispositivo (bobina ⇄ contatos), em todo o esquema
  const byDevice = new Map<string, BuiltElement[]>();
  for (const sec of built.sections) for (const e of sec.elems) byDevice.set(e.device, [...(byDevice.get(e.device) ?? []), e]);

  for (const e of s.elems) {
    if (!inPage(e.col)) continue;
    const xs = e.cols.map(colX);
    const x = xs.reduce((a, c) => a + c, 0) / xs.length;
    const y0 = yNet(e.top[0], yOf(e.yTop));
    const y1 = e.bottom.length ? yNet(e.bottom[0], yOf(e.yBottom)) : y0 + rowH;
    const yc = e.kind === 'motor' ? y0 + Math.min(15.5, rowH * 0.6) : (y0 + y1) / 2;
    p.on('FIOS');
    if (e.kind === 'motor') {
      for (const px of xs) p.line(px, y0, px, yc - 5.5);
    } else {
      p.line(x, y0, x, yc - 5);
      p.line(x, yc + 5, x, y1);
    }
    symbol(p, e, x, yc, xs);
    const lx = e.kind === 'motor' ? Math.max(...xs) + 9 : x + (e.kind === 'io' ? 5.5 : 5);
    const room = CW - 10;
    p.on('TEXTOS').text(lx, yc - 3.8, fit(e.device, room, 2.8, true), { h: 2.8, bold: true });
    p.text(lx, yc - 0.6, fit(e.kind === 'motor' ? 'U V W' : e.pins + (e.kind === 'contact' ? (e.nc ? ' NF' : ' NA') : ''), room, 2.2), { h: 2.2, muted: true });
    const sib = (byDevice.get(e.device) ?? []).filter((q) => q !== e);
    let k = 0;
    p.on('REFERENCIAS');
    const row = (t: string) => p.text(lx, yc + 2.8 + 2.9 * k++, fit(t, room, 2.2), { h: 2.2 });
    if (e.kind === 'coil' || e.kind === 'lamp' || e.kind === 'load') {
      // espelho de contatos: contatos comandados pelo estado desta carga
      const cs = sib.filter((q) => q.kind === 'contact' && q.ctrl === e.state);
      const max = cs.length > 4 ? 3 : 4;
      cs.slice(0, max).forEach((q) => row(`/${q.ref} ${q.pins} ${q.nc ? 'NF' : 'NA'}`));
      if (cs.length > max) row(`… +${cs.length - max}`);
    } else if (e.kind === 'contact') {
      const coil = sib.find((q) => q.kind !== 'contact' && q.state !== undefined && q.state === e.ctrl);
      if (coil) row(`/${coil.ref} ${coil.pins}`);
    } else if (e.kind === 'io') {
      // ponto de I/O → folha de I/O do CLP
      const sh = ioSheet.get(`${e.device}.${e.pins}`);
      if (sh) row(`/${sh} I/O`);
    }
  }
}

/* ------------------------------ folha do CLP ------------------------------ */

function plcSheet(p: Pen, page: SchematicPage, model: SchematicModel) {
  const plc = model.plcs[page.plc!]!;
  const rowFrom = page.rowFrom ?? 0;
  p.on('TEXTOS').text(M + 4, M + 8, `${plc.cpu} — ${plc.name}`, { h: 4, bold: true });
  p.text(M + 4, M + 13, 'Régua de I/O: endereço no programa, borne físico e o que está ligado em cada ponto.', { h: 2.5, muted: true });

  // rack: CPU + módulos na ordem dos slots
  const n = plc.modules.length;
  const bw = Math.min(56, (SHEET_W - 2 * M - 8) / n - 4);
  plc.modules.forEach((m, i) => {
    const x = M + 4 + i * (bw + 4);
    const y = M + 17;
    p.on('SIMBOLOS').rect(x, y, bw, 20, { lw: i === 0 ? 0.5 : 0.3 });
    p.on('TEXTOS').text(x + 2, y + 4.5, `${m.id} · ${m.slot === 0 ? 'CPU' : `slot ${m.slot}`}`, { h: 3, bold: true });
    p.text(x + 2, y + 9, fit(m.name, bw - 4, 2.2), { h: 2.2, muted: true });
    m.ranges.forEach((r, k) => p.text(x + 2 + (k % 2) * (bw / 2), y + 13.5 + Math.floor(k / 2) * 3.6, r, { h: 2.4 }));
  });

  const top = M + 44;
  const rowH = (TB_Y - 6 - top - 8) / PLC_ROWS_PER_SHEET;
  const table = (x: number, title: string, points: SchematicPlcPoint[]) => {
    const w = (SHEET_W - 2 * M - 12) / 2;
    // colunas: borne | endereço | módulo:borne | ligado a | descrição | ref.
    const cols = [0, 11, 24, 46, 84, w - 15, w];
    p.on('TEXTOS').text(x, top - 2, title, { h: 3.2, bold: true });
    p.on('TABELAS').rect(x, top, w, 6 + PLC_ROWS_PER_SHEET * rowH, { lw: 0.35 });
    p.line(x, top + 6, x + w, top + 6, { w: 0.35 });
    for (const c of cols.slice(1, -1)) p.line(x + c, top, x + c, top + 6 + PLC_ROWS_PER_SHEET * rowH);
    const heads = ['Borne', 'End.', 'Módulo:borne', 'Ligado a', 'Descrição', 'Ref.'];
    p.on('TEXTOS');
    heads.forEach((h, i) => p.text(x + cols[i]! + 1, top + 4.2, h, { h: 2.2, bold: true }));
    points.slice(rowFrom, rowFrom + PLC_ROWS_PER_SHEET).forEach((pt, r) => {
      const y = top + 6 + r * rowH;
      const yb = y + rowH / 2 + 1;
      if (r > 0) p.on('TABELAS').line(x, y, x + w, y, { w: 0.13 });
      // borne da régua: quadrado com círculo (IEC 60617 borne)
      const s = Math.min(4.6, rowH - 1.6);
      p.on('SIMBOLOS').rect(x + 4.5 - s / 2, y + (rowH - s) / 2, s, s);
      p.circle(x + 4.5, y + rowH / 2, s / 3.4);
      const cell = (i: number, t: string, o: { bold?: boolean; muted?: boolean; layer?: 'TEXTOS' | 'REFERENCIAS' } = {}) =>
        p.on(o.layer ?? 'TEXTOS').text(x + cols[i]! + 1, yb, fit(t, cols[i + 1]! - cols[i]! - 2, 2.3), { h: 2.3, ...(o.bold ? { bold: true } : {}), ...(o.muted ? { muted: true } : {}) });
      cell(1, pt.address, { bold: true });
      cell(2, `${pt.component}:${pt.terminal}`);
      cell(3, pt.connections.length ? pt.connections.join(', ') : '—', { muted: !pt.connections.length });
      cell(4, pt.signal ? `${pt.description} [${pt.signal}]` : pt.description, { muted: !pt.connections.length });
      cell(5, pt.ref ? `/${pt.ref}` : '', { layer: 'REFERENCIAS' });
    });
    if (!points.length && rowFrom === 0) p.on('TEXTOS').text(x + 2, top + 6 + rowH / 2 + 1, '(nenhum)', { h: 2.3, muted: true });
  };
  table(M + 4, 'Entradas', plc.inputs);
  table(SHEET_W / 2 + 2, 'Saídas', plc.outputs);
}

/* ------------------------------ listas ------------------------------ */

function listSheet(p: Pen, page: SchematicPage, model: SchematicModel) {
  const { lines } = model.lists[page.list!]!;
  const lh = (TB_Y - 8 - (M + 12)) / LIST_LINES_PER_SHEET;
  const x = M + 6;
  let y = M + 12;
  const bomCols = [0, 14, 160];
  const wireCols = [0, 24, 90, 156, 200];
  for (const l of lines) {
    switch (l.kind) {
      case 'title':
        p.on('TEXTOS').text(x, y + lh - 0.6, l.text, { h: 3.5, bold: true });
        break;
      case 'header':
        p.on('TEXTOS');
        if (l.table === 'bom') ['Qtd', 'Descrição', 'Tags'].forEach((h, i) => p.text(x + bomCols[i]!, y + lh - 1.2, h, { h: 2.5, bold: true }));
        else ['Fio', 'De', 'Para', 'Cor', 'Identificação'].forEach((h, i) => p.text(x + wireCols[i]!, y + lh - 1.2, h, { h: 2.5, bold: true }));
        p.on('TABELAS').line(x, y + lh, SHEET_W - M - 6, y + lh, { w: 0.25 });
        break;
      case 'bom':
        p.on('TEXTOS').text(x, y + lh - 1.2, String(l.qty), { h: 2.5 });
        p.text(x + bomCols[1]!, y + lh - 1.2, fit(l.description, 144, 2.5), { h: 2.5 });
        p.text(x + bomCols[2]!, y + lh - 1.2, fit(l.tags, SHEET_W - 2 * M - 12 - 160, 2.5), { h: 2.5 });
        break;
      case 'wire':
        p.on('TEXTOS');
        [l.id, l.from, l.to, l.color, l.label].forEach((t, i) => p.text(x + wireCols[i]!, y + lh - 1.2, fit(t, (wireCols[i + 1] ?? 380) - wireCols[i]! - 2, 2.5), { h: 2.5 }));
        break;
      case 'gap':
        break;
    }
    y += lh;
  }
}

/* ------------------------------ montagem ------------------------------ */

/** Desenha todas as folhas (circuitos → CLPs → listas). */
export function buildSchematicDrawing(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): SchematicDrawing {
  const { built, pages, model } = layoutSchematic(project, registry, options);
  const sheetOfCol = (section: number, col: number) => {
    const pg = pages.find((q) => q.kind === 'circuit' && q.section === section && col >= q.from! && col < q.to!)!;
    return { sheet: pg.number, pcol: col - pg.from! };
  };
  const ioSheet = new Map<string, number>();
  for (const plc of model.plcs) {
    for (const list of [plc.inputs, plc.outputs]) {
      list.forEach((pt, i) => ioSheet.set(`${pt.component}.${pt.terminal}`, plc.sheets[Math.floor(i / PLC_ROWS_PER_SHEET)]!));
    }
  }
  const sheets = pages.map((page): SchematicSheet => {
    const p = new Pen();
    if (page.kind === 'circuit') circuitSheet(p, page, built, sheetOfCol, ioSheet);
    else if (page.kind === 'plc') plcSheet(p, page, model);
    else listSheet(p, page, model);
    frame(p, page, pages.length, project.name, options);
    return { number: page.number, kind: page.kind, title: page.title, shapes: p.shapes };
  });
  return { width: SHEET_W, height: SHEET_H, projectName: project.name, model, sheets };
}

/* ------------------------------ SVG ------------------------------ */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (v: number) => String(Math.round(v * 100) / 100);
const INK = '#111';
const LAYER_COLOR: Record<SchematicLayer, string> = {
  MOLDURA: '#444',
  BARRAMENTOS: INK,
  FIOS: INK,
  SIMBOLOS: INK,
  TEXTOS: INK,
  REFERENCIAS: '#0660c0',
  TABELAS: '#666',
};

function shapeSvg(s: SchematicShape): string {
  const color = LAYER_COLOR[s.layer];
  switch (s.t) {
    case 'line':
      return `<line x1="${n2(s.x1)}" y1="${n2(s.y1)}" x2="${n2(s.x2)}" y2="${n2(s.y2)}" stroke="${color}" stroke-width="${s.w ?? 0.3}"${s.dash ? ' stroke-dasharray="1.2 0.8"' : ''}/>`;
    case 'rect':
      return `<rect x="${n2(s.x)}" y="${n2(s.y)}" width="${n2(s.w)}" height="${n2(s.h)}" fill="${s.fill ?? 'none'}" stroke="${color}" stroke-width="${s.lw ?? 0.3}"${s.dash ? ' stroke-dasharray="1.2 0.8"' : ''}/>`;
    case 'circle':
      return `<circle cx="${n2(s.cx)}" cy="${n2(s.cy)}" r="${n2(s.r)}" fill="${s.filled ? color : '#fff'}" stroke="${color}" stroke-width="0.3"/>`;
    case 'text':
      return `<text x="${n2(s.x)}" y="${n2(s.y)}" font-size="${n2(s.h * 1.4)}"${s.bold ? ' font-weight="700"' : ''}${s.anchor && s.anchor !== 'start' ? ` text-anchor="${s.anchor}"` : ''} fill="${s.muted ? '#555' : color}">${esc(s.s)}</text>`;
  }
}

/** Conteúdo de uma folha (sem o elemento <svg>), em mm. */
function sheetBody(sheet: SchematicSheet) {
  return `<g data-sheet="${sheet.number}"><rect width="${SHEET_W}" height="${SHEET_H}" fill="#fff"/>\n${sheet.shapes.map(shapeSvg).join('\n')}\n</g>`;
}

/** Uma folha A3 por SVG (420×297 mm). */
export function generateSchematicSheetsSvg(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): string[] {
  return buildSchematicDrawing(project, registry, options).sheets.map(
    (s) =>
      `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_W} ${SHEET_H}" width="${SHEET_W}mm" height="${SHEET_H}mm" font-family="Arial, Helvetica, sans-serif">\n${sheetBody(s)}\n</svg>\n`,
  );
}

/** Todas as folhas num só SVG, empilhadas (pré-visualização/arquivo único). */
export function generateSchematicSvg(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): string {
  const { sheets } = buildSchematicDrawing(project, registry, options);
  const gap = 10;
  const h = sheets.length * SHEET_H + (sheets.length - 1) * gap;
  const body = sheets.map((s, i) => `<g transform="translate(0 ${i * (SHEET_H + gap)})">${sheetBody(s)}</g>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_W} ${h}" width="${SHEET_W}mm" height="${h}mm" font-family="Arial, Helvetica, sans-serif">\n<rect width="${SHEET_W}" height="${h}" fill="#ddd"/>\n${body}\n</svg>\n`;
}
