/**
 * Esquema elétrico (F5.3): gera o diagrama do quadro montado a partir do projeto + manifestos.
 *
 * Portável (sem DOM/Node) e determinístico: mesma entrada → mesmo SVG. Não conhece tipos de
 * componente: os elementos vêm dos behaviors do manifesto (load, contact, three-phase-load,
 * plc-runtime…) e os símbolos são escolhidos pela dica opcional `manifest.schematic`.
 *
 * Método: nets por união de fios/pontes → elementos de dois polos entre nets → níveis por
 * distância ao barramento positivo (L+/L1…) → colunas por encadeamento de nets (cada coluna é
 * uma "trilha" vertical entre os barramentos). Desmembrado (IEC 61082): bobina e contatos do
 * mesmo dispositivo aparecem separados, com referência cruzada `folha.coluna`.
 */
import { resolvePlcSystems } from './plc-system';
import type { ComponentManifest, Project } from './types';

export interface SchematicRegistry {
  has(id: string): boolean;
  get(id: string): ComponentManifest;
}

export interface SchematicOptions {
  /** Data exibida no carimbo (ex.: "2026-12-17"). Padrão: vazio (mantém a saída determinística). */
  date?: string;
  revision?: string;
  author?: string;
  /** Incluir lista de materiais e lista de fios. Padrão: true. */
  tables?: boolean;
}

export type SchematicSectionKind = 'power' | 'control' | 'aux';
type SymbolKind = 'contact' | 'coil' | 'lamp' | 'load' | 'motor' | 'io' | 'signal' | 'meter';

export interface SchematicElement {
  device: string;
  kind: SymbolKind;
  /** Pinos, ex.: "13-14" ou "A1-A2"; para I/O, o borne. */
  pins: string;
  /** Endereço (I/O do CLP) ou texto extra do símbolo. */
  text?: string;
  nc?: boolean;
  actuator?: string;
  /** Posição calculada: coluna (0-based) e referência cruzada "folha.coluna" (1-based). */
  col: number;
  ref: string;
}

export interface SchematicSection {
  kind: SchematicSectionKind;
  title: string;
  columns: number;
  elements: SchematicElement[];
}

export interface SchematicModel {
  sections: SchematicSection[];
}

interface Elem {
  device: string;
  order: number;
  kind: SymbolKind;
  pins: string;
  text?: string;
  nc?: boolean;
  actuator?: string;
  a: string[];
  b: string[];
  require?: string;
  // layout
  top: string[];
  bottom: string[];
  cols: number[];
  col: number;
  ref: string;
  section: number;
  yTop: number;
  yBottom: number;
}

interface Source {
  device: string;
  label: string;
  rails: { net: string; name: string; negative: boolean }[];
  threePhase: boolean;
  voltage: number;
  kind: 'dc' | 'ac';
}

class UnionFind {
  private p = new Map<string, string>();
  find(x: string): string {
    if (!this.p.has(x)) this.p.set(x, x);
    let r = x;
    while (this.p.get(r) !== r) r = this.p.get(r)!;
    let c = x;
    while (this.p.get(c) !== r) {
      const n = this.p.get(c)!;
      this.p.set(c, r);
      c = n;
    }
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(rb, ra);
  }
}

const key = (c: string, t: string) => `${c}.${t}`;

/** Monta o modelo (nets, elementos, seções, colunas e referências cruzadas). */
function build(project: Project, registry: SchematicRegistry) {
  const instances = project.components.filter((c) => registry.has(c.type));
  const nets = new UnionFind();
  for (const w of project.wires) nets.union(key(w.from.component, w.from.terminal), key(w.to.component, w.to.terminal));
  for (const c of instances) {
    for (const b of registry.get(c.type).behaviors) {
      if (b.type === 'bridge') for (const t of b.terminals.slice(1)) nets.union(key(c.id, b.terminals[0]!), key(c.id, t));
    }
  }
  const net = (c: string, t: string) => nets.find(key(c, t));
  const size = new Map<string, number>();
  for (const c of instances) {
    for (const t of registry.get(c.type).terminals) {
      const r = net(c.id, t.id);
      size.set(r, (size.get(r) ?? 0) + 1);
    }
  }

  // endereço do programa de cada ponto de I/O: módulos de expansão usam a numeração
  // contínua da CPU (borne I0 do DI8 no slot 1 → I4), não o endereço local do manifesto
  const globalAddr = new Map<string, string>();
  for (const sys of resolvePlcSystems(project, registry).systems.values()) {
    for (const p of [...sys.digitalInputs, ...sys.digitalOutputs, ...sys.analogInputs, ...sys.analogOutputs]) {
      globalAddr.set(key(p.component, p.local), p.address);
    }
  }
  const addr = (component: string, local: string) => globalAddr.get(key(component, local)) ?? local;

  const elems: Elem[] = [];
  const sources: Source[] = [];
  const cpuNegative = new Map<string, string>();
  for (const c of instances) {
    for (const b of registry.get(c.type).behaviors) {
      if (b.type === 'plc-runtime') cpuNegative.set(c.id, net(c.id, b.supply.negative));
    }
  }
  const mk = (e: Partial<Elem> & Pick<Elem, 'device' | 'kind' | 'pins' | 'a' | 'b'>, order: number): void => {
    elems.push({ order, top: [], bottom: [], cols: [], col: -1, ref: '', section: -1, yTop: 0, yBottom: 0, ...e });
  };

  instances.forEach((c, ci) => {
    const m = registry.get(c.type);
    const base = ci * 1000;
    m.behaviors.forEach((b, bi) => {
      const order = base + bi;
      const n = (t: string) => net(c.id, t);
      switch (b.type) {
        case 'power-source':
          sources.push({
            device: c.id,
            label: `${c.id} · ${b.voltage} V ${b.kind === 'dc' ? 'c.c.' : 'c.a.'}`,
            rails: [
              { net: n(b.positive), name: b.positive, negative: false },
              { net: n(b.negative), name: b.negative, negative: b.kind === 'dc' },
            ],
            threePhase: false,
            voltage: b.voltage,
            kind: b.kind,
          });
          break;
        case 'three-phase-source':
          sources.push({
            device: c.id,
            label: `${c.id} · ${b.voltage} V 3~${b.frequency ? ` ${b.frequency} Hz` : ''}`,
            rails: b.phases.map((t) => ({ net: n(t), name: t, negative: false })),
            threePhase: true,
            voltage: b.voltage,
            kind: 'ac',
          });
          break;
        case 'load':
          mk(
            {
              device: c.id,
              kind: m.schematic?.load === 'lamp' ? 'lamp' : m.schematic?.load === 'generic' ? 'load' : 'coil',
              pins: `${b.terminals[0]}-${b.terminals[1]}`,
              a: [n(b.terminals[0])],
              b: [n(b.terminals[1])],
            },
            order,
          );
          break;
        case 'three-phase-load':
          mk({ device: c.id, kind: 'motor', pins: b.terminals.join(''), a: b.terminals.map(n), b: [] }, order);
          break;
        case 'contact':
          mk(
            {
              device: c.id,
              kind: 'contact',
              pins: `${b.terminals[0]}-${b.terminals[1]}`,
              nc: b.normallyClosed,
              actuator: m.schematic?.actuator,
              a: [n(b.terminals[0])],
              b: [n(b.terminals[1])],
            },
            order,
          );
          break;
        case 'analog-source':
          mk({ device: c.id, kind: 'signal', pins: b.terminals.join('-'), text: b.signal === 'voltage' ? 'V' : 'mA', a: [n(b.terminals[0])], b: [n(b.terminals[1])] }, order);
          break;
        case 'analog-meter':
          mk({ device: c.id, kind: 'meter', pins: b.terminals.join('-'), text: b.unit, a: [n(b.terminals[0])], b: [n(b.terminals[1])] }, order);
          break;
        case 'plc-runtime': {
          const pos = n(b.supply.positive);
          const neg = n(b.supply.negative);
          mk({ device: c.id, kind: 'io', pins: `${b.supply.positive}-${b.supply.negative}`, text: 'alim.', a: [pos], b: [neg] }, order);
          b.digitalInputs.forEach((d, i) => mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [neg], require: n(d.terminal) }, order + 0.001 * (i + 1)));
          b.digitalOutputs.forEach((d, i) => mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [pos], b: [n(d.terminal)], require: n(d.terminal) }, order + 0.01 + 0.001 * (i + 1)));
          (b.analogInputs ?? []).forEach((d, i) => mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [neg], require: n(d.terminal) }, order + 0.02 + 0.001 * (i + 1)));
          (b.analogOutputs ?? []).forEach((d, i) => mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [neg], require: n(d.terminal) }, order + 0.03 + 0.001 * (i + 1)));
          break;
        }
        case 'plc-expansion': {
          const cpuNeg = (c.expansionOf && cpuNegative.get(c.expansionOf)) || undefined;
          const common = b.analogCommon ? n(b.analogCommon) : cpuNeg;
          const supply = b.outputSupply ? n(b.outputSupply) : undefined;
          (b.digitalInputs ?? []).forEach((d, i) => cpuNeg && mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [cpuNeg], require: n(d.terminal) }, order + 0.001 * (i + 1)));
          (b.digitalOutputs ?? []).forEach((d, i) => supply && mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [supply], b: [n(d.terminal)], require: n(d.terminal) }, order + 0.01 + 0.001 * (i + 1)));
          (b.analogInputs ?? []).forEach((d, i) => common && mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [common], require: n(d.terminal) }, order + 0.02 + 0.001 * (i + 1)));
          (b.analogOutputs ?? []).forEach((d, i) => common && mk({ device: c.id, kind: 'io', pins: d.terminal, text: addr(c.id, d.address), a: [n(d.terminal)], b: [common], require: n(d.terminal) }, order + 0.03 + 0.001 * (i + 1)));
          break;
        }
        default:
          break;
      }
    });
  });

  // só desenha elementos ligados (ponta I/O exige o próprio borne ligado)
  const wired = (r: string) => (size.get(r) ?? 0) >= 2;
  const drawn = elems.filter((e) => (e.require !== undefined ? wired(e.require) : [...e.a, ...e.b].some(wired)));
  const liveSources = sources.filter((s) => s.rails.some((r) => wired(r.net)));

  // seções = componentes conexos de nets
  const secs = new UnionFind();
  for (const e of drawn) for (const x of [...e.a, ...e.b]) secs.union([...e.a, ...e.b][0]!, x);
  for (const s of liveSources) for (const r of s.rails) secs.union(s.rails[0]!.net, r.net);
  const groups = new Map<string, { elems: Elem[]; sources: Source[] }>();
  const grp = (net: string) => {
    const r = secs.find(net);
    if (!groups.has(r)) groups.set(r, { elems: [], sources: [] });
    return groups.get(r)!;
  };
  for (const e of drawn) grp([...e.a, ...e.b][0]!).elems.push(e);
  for (const s of liveSources) grp(s.rails[0]!.net).sources.push(s);
  const rank = (g: { sources: Source[] }) => (g.sources.some((s) => s.threePhase) ? 0 : g.sources.length ? 1 : 2);
  const ordered = [...groups.values()].sort((x, y) => rank(x) - rank(y));

  const sectionsOut: { kind: SchematicSectionKind; title: string; sources: Source[]; elems: Elem[]; levels: Map<string, number>; maxLevel: number; columns: number }[] = [];
  ordered.forEach((g, si) => {
    const nameOf = new Map<string, string>();
    for (const s of g.sources) for (const r of s.rails) nameOf.set(r.net, r.name);
    // níveis: BFS a partir dos barramentos positivos (a→b), neutro/negativo no fim
    const adj = new Map<string, Set<string>>();
    const link = (x: string, y: string) => {
      if (!adj.has(x)) adj.set(x, new Set());
      if (!adj.has(y)) adj.set(y, new Set());
      adj.get(x)!.add(y);
      adj.get(y)!.add(x);
    };
    for (const e of g.elems) {
      for (const x of e.a) adj.has(x) || adj.set(x, new Set());
      for (const x of e.a) for (const y of e.b) link(x, y);
    }
    const levels = new Map<string, number>();
    const negatives = new Set(g.sources.flatMap((s) => s.rails.filter((r) => r.negative).map((r) => r.net)));
    const queue: string[] = [];
    const seed = (n: string) => {
      if (!levels.has(n)) {
        levels.set(n, 0);
        queue.push(n);
      }
    };
    g.sources.forEach((s) => s.rails.filter((r) => !r.negative).forEach((r) => seed(r.net)));
    const walk = () => {
      while (queue.length) {
        const cur = queue.shift()!;
        for (const nx of adj.get(cur) ?? []) {
          if (!levels.has(nx)) {
            levels.set(nx, levels.get(cur)! + 1);
            queue.push(nx);
          }
        }
      }
    };
    walk();
    for (const n of [...adj.keys()].sort()) {
      if (!levels.has(n)) {
        seed(n);
        walk();
      }
    }
    let maxLevel = 0;
    for (const [n, l] of levels) if (!negatives.has(n)) maxLevel = Math.max(maxLevel, l);
    // Elementos sem polo "b" (motor) pendem do último nível.
    for (const e of g.elems) if (!e.b.length) maxLevel = Math.max(maxLevel, (levels.get(e.a[0]!) ?? 0) + 1);
    if (negatives.size) {
      maxLevel += 1;
      for (const n of negatives) levels.set(n, maxLevel);
    }

    for (const e of g.elems) {
      const la = levels.get(e.a[0]!) ?? 0;
      const lb = e.b.length ? (levels.get(e.b[0]!) ?? 0) : la + 1;
      const flip = e.b.length > 0 && lb < la;
      e.top = flip ? e.b : e.a;
      e.bottom = flip ? e.a : e.b;
      e.yTop = Math.min(la, lb);
      e.yBottom = Math.max(la, lb);
      e.section = si;
    }
    // colunas por encadeamento de nets
    const cols: { last: string | null }[] = [];
    const sorted = [...g.elems].sort((x, y) => x.yTop - y.yTop || x.order - y.order);
    for (const e of sorted) {
      const found = e.top.map((t) => cols.findIndex((c) => c.last === t));
      const usable = found.every((i, k) => i >= 0 && found.indexOf(i) === k);
      if (usable) {
        e.cols = found;
      } else {
        e.cols = e.top.map(() => {
          cols.push({ last: null });
          return cols.length - 1;
        });
      }
      for (const ci of e.cols) cols[ci]!.last = null;
      if (e.bottom.length) cols[e.cols[0]!]!.last = e.bottom[0]!;
      e.col = e.cols[0]!;
    }
    const volts = g.sources.map((s) => s.voltage);
    const title =
      rank(g) === 0
        ? `Circuito de potência — ${volts[0]} V c.a. trifásico`
        : rank(g) === 1
          ? `Circuito de comando — ${volts.join(' / ')} V ${g.sources[0]!.kind === 'dc' ? 'c.c.' : 'c.a.'}`
          : 'Circuito auxiliar / sinais';
    sectionsOut.push({ kind: rank(g) === 0 ? 'power' : rank(g) === 1 ? 'control' : 'aux', title, sources: g.sources, elems: sorted, levels, maxLevel, columns: Math.max(cols.length, 1) });
    void nameOf;
  });

  // referências cruzadas (folha.coluna, 1-based)
  for (const s of sectionsOut) for (const e of s.elems) e.ref = `${e.section + 1}.${e.col + 1}`;
  return { sections: sectionsOut, instances };
}

/** Modelo simplificado (útil para testes e para outros formatos, ex.: DXF). */
export function buildSchematicModel(project: Project, registry: SchematicRegistry): SchematicModel {
  const { sections } = build(project, registry);
  return {
    sections: sections.map((s) => ({
      kind: s.kind,
      title: s.title,
      columns: s.columns,
      elements: s.elems.map((e) => ({ device: e.device, kind: e.kind, pins: e.pins, text: e.text, nc: e.nc, actuator: e.actuator, col: e.col, ref: e.ref })),
    })),
  };
}

/* ------------------------------ SVG ------------------------------ */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const CW = 120; // largura da coluna
const ROW = 110; // distância entre níveis
const LM = 150; // margem esquerda (rótulo dos barramentos)
const TOP = 56;
const INK = '#111';

function text(x: number, y: number, s: string, o: { size?: number; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; fill?: string } = {}) {
  return `<text x="${x}" y="${y}" font-size="${o.size ?? 11}"${o.bold ? ' font-weight="700"' : ''} text-anchor="${o.anchor ?? 'start'}" fill="${o.fill ?? INK}">${esc(s)}</text>`;
}
const line = (x1: number, y1: number, x2: number, y2: number, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${extra}/>`;

/** Desenha o símbolo vertical centrado em (x, yc), ocupando yc±20 (motor/box: ver abaixo). */
function symbol(e: Elem, x: number, yc: number, xs: number[]): string {
  const o: string[] = [];
  const t = yc - 20;
  const b = yc + 20;
  switch (e.kind) {
    case 'contact': {
      o.push(line(x, t, x, yc - 12), line(x, yc + 12, x, b));
      o.push(line(x, yc + 12, x - 10, yc - 12));
      if (e.nc) o.push(line(x - 10, yc - 12, x, yc - 12));
      const mx = x - 5;
      const act = e.actuator;
      if (act === 'push' || act === 'estop') {
        o.push(line(mx, yc, mx + 20, yc, 'stroke-dasharray="3 2"'), line(mx + 20, yc - 5, mx + 20, yc + 5));
        if (act === 'estop') o.push(`<circle cx="${mx + 20}" cy="${yc}" r="5" fill="none"/>`);
      } else if (act === 'selector' || act === 'switch') {
        o.push(line(mx, yc, mx + 20, yc, 'stroke-dasharray="3 2"'), line(mx + 20, yc, mx + 20, yc - 6));
      } else if (act === 'breaker') {
        o.push(line(x - 14, yc - 16, x - 6, yc - 8), line(x - 14, yc - 8, x - 6, yc - 16));
      } else if (act === 'thermal') {
        o.push(`<path d="M ${mx} ${yc} h 14 v 6 h 6" fill="none"/>`);
      }
      break;
    }
    case 'coil':
      o.push(line(x, t, x, yc - 14), line(x, yc + 14, x, b), `<rect x="${x - 13}" y="${yc - 14}" width="26" height="28" fill="#fff"/>`);
      break;
    case 'lamp':
      o.push(line(x, t, x, yc - 13), line(x, yc + 13, x, b), `<circle cx="${x}" cy="${yc}" r="13" fill="#fff"/>`, line(x - 9, yc - 9, x + 9, yc + 9), line(x - 9, yc + 9, x + 9, yc - 9));
      break;
    case 'load':
      o.push(line(x, t, x, yc - 10), line(x, yc + 10, x, b), `<rect x="${x - 8}" y="${yc - 10}" width="16" height="20" fill="#fff"/>`);
      break;
    case 'io':
      o.push(line(x, t, x, yc - 16), line(x, yc + 16, x, b), `<rect x="${x - 22}" y="${yc - 16}" width="44" height="32" fill="#eef3f8" stroke-dasharray="4 2"/>`, text(x, yc + 4, e.text ?? '', { size: 10, anchor: 'middle' }));
      break;
    case 'signal':
    case 'meter':
      o.push(line(x, t, x, yc - 13), line(x, yc + 13, x, b), `<circle cx="${x}" cy="${yc}" r="13" fill="#fff"/>`, text(x, yc + 4, e.text ?? '', { size: 10, anchor: 'middle' }));
      break;
    case 'motor': {
      const x0 = Math.min(...xs) - 30;
      const x1 = Math.max(...xs) + 30;
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      o.push(`<rect x="${x0}" y="${yc - 22}" width="${x1 - x0}" height="52" rx="6" fill="#fff"/>`, `<circle cx="${cx}" cy="${yc + 4}" r="20" fill="none"/>`, text(cx, yc + 4, 'M', { size: 13, bold: true, anchor: 'middle' }), text(cx, yc + 17, '3~', { size: 9, anchor: 'middle' }));
      break;
    }
  }
  return o.join('');
}

export function generateSchematicSvg(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): string {
  const { sections, instances } = build(project, registry);
  const out: string[] = [];
  const widths = sections.map((s) => LM + s.columns * CW + 40);
  const width = Math.max(960, ...widths);

  // referências cruzadas por dispositivo (bobina ⇄ contatos)
  const byDevice = new Map<string, Elem[]>();
  for (const s of sections) for (const e of s.elems) byDevice.set(e.device, [...(byDevice.get(e.device) ?? []), e]);

  let y = 0;
  out.push(text(24, 30, `Esquema elétrico — ${project.name}`, { size: 18, bold: true }));
  y = TOP;

  sections.forEach((s, si) => {
    const sy = y;
    const yOf = (level: number) => sy + 40 + level * ROW;
    const sw = width - 48;
    out.push(`<g data-section="${si + 1}">`);
    out.push(`<rect x="24" y="${sy}" width="${sw}" height="${40 + s.maxLevel * ROW + 40}" fill="none" stroke="#999" stroke-width="0.6"/>`);
    out.push(text(32, sy + 18, `${si + 1}. ${s.title}`, { size: 13, bold: true }));
    const colX = (c: number) => LM + c * CW + CW / 2;
    const rightEdge = LM + s.columns * CW;

    // conexões de cada net → x
    const touches = new Map<string, Set<number>>();
    const touch = (n: string, x: number) => {
      if (!touches.has(n)) touches.set(n, new Set());
      touches.get(n)!.add(x);
    };
    for (const e of s.elems) {
      e.top.forEach((n, k) => touch(n, colX(e.cols[k] ?? e.col)));
      e.bottom.forEach((n, k) => touch(n, colX(e.cols[k] ?? e.col)));
    }
    const railNames = new Map<string, string>();
    const phaseRails = new Set<string>();
    for (const src of s.sources) {
      for (const r of src.rails) {
        railNames.set(r.net, `${r.name}`);
        if (src.threePhase) phaseRails.add(r.net);
      }
    }
    out.push(`<g stroke="${INK}" stroke-width="1.2" fill="none" font-family="Arial, sans-serif">`);
    for (const [n, xsSet] of touches) {
      const l = s.levels.get(n);
      if (l === undefined) continue;
      const xs = [...xsSet].sort((p, q) => p - q);
      // fases L1/L2/L3 ficam em trilhas separadas: sem barramento comum (evita parecer curto)
      const isPhase = phaseRails.has(n);
      if (isPhase) {
        for (const x of xs) out.push(`<circle cx="${x}" cy="${yOf(l)}" r="3" fill="#fff"/>`, text(x + 6, yOf(l) - 6, railNames.get(n)!, { size: 12, bold: true }));
        continue;
      }
      const isRail = railNames.has(n);
      const x0 = isRail ? LM - 20 : xs[0]!;
      const x1 = isRail ? rightEdge : xs[xs.length - 1]!;
      if (x1 > x0) out.push(line(x0, yOf(l), x1, yOf(l), isRail ? 'stroke-width="2"' : ''));
      if (xs.length > 1) for (const x of xs) out.push(`<circle cx="${x}" cy="${yOf(l)}" r="2.6" fill="${INK}" stroke="none"/>`);
    }
    out.push('</g>');
    for (const [n, name] of railNames) {
      if (phaseRails.has(n)) continue;
      const l = s.levels.get(n)!;
      const src = s.sources.find((q) => q.rails.some((r) => r.net === n))!;
      out.push(text(32, yOf(l) - 5, name, { size: 12, bold: true }), text(32, yOf(l) + 12, src.device, { size: 9, fill: '#555' }));
    }

    // elementos
    out.push(`<g stroke="${INK}" stroke-width="1.2" fill="none" font-family="Arial, sans-serif">`);
    for (const e of s.elems) {
      const xs = e.cols.map(colX);
      const x = xs.reduce((a, c) => a + c, 0) / xs.length;
      const y0 = yOf(e.yTop);
      const y1 = e.bottom.length ? yOf(e.yBottom) : y0 + ROW;
      const yc = e.kind === 'motor' ? y0 + 62 : (y0 + y1) / 2;
      if (e.kind === 'motor') {
        for (const px of xs) out.push(line(px, y0, px, yc - 22));
      } else {
        out.push(line(x, y0, x, yc - 20), line(x, yc + 20, x, y1));
      }
      out.push(symbol(e, x, yc, xs));
      const lx = e.kind === 'motor' ? Math.max(...xs) + 36 : x + 24;
      const tag = e.kind === 'io' ? e.device : e.device;
      out.push(text(lx, yc - 18, tag, { size: 11, bold: true }));
      out.push(text(lx, yc - 7, e.kind === 'io' ? `${e.pins}` : e.kind === 'motor' ? 'U V W' : e.pins + (e.kind === 'contact' ? (e.nc ? ' NF' : ' NA') : ''), { size: 9, fill: '#444' }));
      const sib = (byDevice.get(e.device) ?? []).filter((q) => q !== e);
      let k = 0;
      const row = (s2: string) => out.push(text(lx, yc + 4 + 10 * k++, s2, { size: 9, fill: '#06c' }));
      if (e.kind === 'coil') {
        const cs = sib.filter((q) => q.kind === 'contact');
        cs.slice(0, 5).forEach((q) => row(`${q.pins} ${q.nc ? 'NF' : 'NA'} → ${q.ref}`));
        if (cs.length > 5) row(`… +${cs.length - 5}`);
      } else if (e.kind === 'contact') {
        const coil = sib.find((q) => q.kind === 'coil');
        if (coil) row(`bobina → ${coil.ref}`);
      }
    }
    out.push('</g>');
    out.push('</g>');
    y = sy + 40 + s.maxLevel * ROW + 40 + 16;
  });

  if (!sections.length) {
    out.push(text(24, y + 20, 'Nenhuma ligação encontrada no projeto — conecte os componentes na bancada para gerar o esquema.', { size: 12 }));
    y += 50;
  }

  // tabelas
  if (options.tables !== false) {
    const groups = new Map<string, { name: string; tags: string[] }>();
    for (const c of instances) {
      const m = registry.get(c.type);
      const g = groups.get(c.type) ?? { name: `${m.name} (v${m.version})`, tags: [] };
      g.tags.push(c.label ? `${c.id} "${c.label}"` : c.id);
      groups.set(c.type, g);
    }
    const t: string[] = [text(24, y + 14, 'Lista de materiais', { size: 13, bold: true })];
    let ty = y + 32;
    t.push(text(24, ty, 'Qtd', { size: 10, bold: true }), text(64, ty, 'Descrição', { size: 10, bold: true }), text(430, ty, 'Tags', { size: 10, bold: true }));
    for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      ty += 14;
      t.push(text(24, ty, String(g.tags.length), { size: 10 }), text(64, ty, g.name, { size: 10 }), text(430, ty, g.tags.join(', '), { size: 10 }));
    }
    ty += 30;
    t.push(text(24, ty, 'Lista de fios', { size: 13, bold: true }));
    ty += 18;
    t.push(text(24, ty, 'Fio', { size: 10, bold: true }), text(110, ty, 'De', { size: 10, bold: true }), text(260, ty, 'Para', { size: 10, bold: true }), text(410, ty, 'Cor', { size: 10, bold: true }), text(500, ty, 'Identificação', { size: 10, bold: true }));
    for (const w of project.wires) {
      ty += 14;
      t.push(
        text(24, ty, w.id, { size: 10 }),
        text(110, ty, `${w.from.component}:${w.from.terminal}`, { size: 10 }),
        text(260, ty, `${w.to.component}:${w.to.terminal}`, { size: 10 }),
        text(410, ty, w.color ?? '—', { size: 10 }),
        text(500, ty, w.label ?? '—', { size: 10 }),
      );
    }
    out.push(`<g font-family="Arial, sans-serif">${t.join('')}</g>`);
    y = ty + 30;
  }

  // carimbo
  const bw = 330;
  const bx = width - bw - 24;
  out.push(
    `<g font-family="Arial, sans-serif"><rect x="${bx}" y="${y}" width="${bw}" height="78" fill="none" stroke="${INK}" stroke-width="1.2"/>`,
    line(bx, y + 26, bx + bw, y + 26, `stroke="${INK}"`),
    line(bx + 200, y + 26, bx + 200, y + 78, `stroke="${INK}"`),
    text(bx + 8, y + 18, project.name.length > 34 ? `${project.name.slice(0, 33)}…` : project.name, { size: 13, bold: true }),
    text(bx + 8, y + 44, `Data: ${options.date ?? '—'}`, { size: 10 }),
    text(bx + 8, y + 62, `Autor: ${options.author ?? '—'}`, { size: 10 }),
    text(bx + 208, y + 44, `Rev.: ${options.revision ?? '0'}`, { size: 10 }),
    text(bx + 208, y + 62, 'Folha 1/1 · QuadroLab', { size: 10 }),
    '</g>',
  );
  const height = y + 78 + 24;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Arial, sans-serif"><rect width="${width}" height="${height}" fill="#fff"/>${out.join('\n')}</svg>\n`;
}
