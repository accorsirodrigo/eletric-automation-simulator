/**
 * Esquema elétrico (F5.3): gera o modelo do diagrama do quadro montado a partir do projeto +
 * manifestos. O desenho (folhas A3 em mm) fica em `schematic-sheets.ts` e os formatos de saída
 * (SVG, DXF) leem esse desenho — nenhum formato é derivado de outro.
 *
 * Portável (sem DOM/Node) e determinístico: mesma entrada → mesma saída. Não conhece tipos de
 * componente: os elementos vêm dos behaviors do manifesto (load, contact, three-phase-load,
 * plc-runtime…) e os símbolos são escolhidos pela dica opcional `manifest.schematic`.
 *
 * Método: nets por união de fios/pontes → elementos de dois polos entre nets → níveis por
 * distância ao barramento positivo (L+/L1…) → colunas por encadeamento de nets (cada coluna é
 * uma "trilha" vertical entre os barramentos). Desmembrado (IEC 61082): bobina e contatos do
 * mesmo dispositivo aparecem separados, com referência cruzada `folha.coluna`.
 *
 * Paginação: cada circuito (potência, comando, auxiliar) começa numa folha nova e é quebrado
 * em folhas de {@link COLUMNS_PER_SHEET} colunas, sem partir um elemento de várias colunas
 * (motor). Depois vêm as folhas de I/O de cada CLP e as listas (materiais e fios).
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
  /** Incluir as folhas de lista de materiais e lista de fios. Padrão: true. */
  tables?: boolean;
  /** Incluir a folha de I/O de cada CLP. Padrão: true. */
  plcSheets?: boolean;
}

/** Colunas (trilhas) por folha A3 de circuito. */
export const COLUMNS_PER_SHEET = 14;
/** Linhas de I/O por tabela (entradas | saídas) numa folha de CLP. */
export const PLC_ROWS_PER_SHEET = 26;
/** Linhas por folha de listas (materiais/fios). */
export const LIST_LINES_PER_SHEET = 44;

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
  /** Coluna no circuito (0-based, contínua entre folhas). */
  col: number;
  /** Folha (1-based) e coluna na folha (1-based). */
  sheet: number;
  column: number;
  /** Referência cruzada "folha.coluna". */
  ref: string;
}

export interface SchematicSection {
  kind: SchematicSectionKind;
  title: string;
  columns: number;
  /** Folhas ocupadas pelo circuito (números 1-based). */
  sheets: number[];
  elements: SchematicElement[];
}

export type SchematicSheetKind = 'circuit' | 'plc' | 'lists';

export interface SchematicSheetInfo {
  number: number;
  kind: SchematicSheetKind;
  title: string;
}

export interface SchematicPlcPoint {
  /** Endereço global no programa (I4, Q0, AI1…). */
  address: string;
  area: 'I' | 'Q' | 'AI' | 'AQ';
  /** Componente que tem o borne (CPU ou módulo) e o slot (0 = CPU). */
  component: string;
  slot: number;
  terminal: string;
  /** Bornes de outros componentes na mesma rede, ex.: "S1:14". Vazio = reserva. */
  connections: string[];
  /** Descrição dos componentes ligados (rótulo da instância ou nome do manifesto). */
  description: string;
  /** Faixa do sinal (analógicos), ex.: "4–20 mA". */
  signal?: string;
  /** Referência cruzada do ponto no circuito ("folha.coluna"), se desenhado. */
  ref?: string;
}

export interface SchematicPlcModule {
  id: string;
  name: string;
  slot: number;
  /** Endereços atribuídos, ex.: "I4–I11". */
  ranges: string[];
}

export interface SchematicPlc {
  cpu: string;
  name: string;
  modules: SchematicPlcModule[];
  inputs: SchematicPlcPoint[];
  outputs: SchematicPlcPoint[];
  sheets: number[];
}

export type SchematicListLine =
  | { kind: 'title'; text: string }
  | { kind: 'header'; table: 'bom' | 'wires' }
  | { kind: 'bom'; qty: number; description: string; tags: string }
  | { kind: 'wire'; id: string; from: string; to: string; color: string; label: string }
  | { kind: 'gap' };

export interface SchematicModel {
  sections: SchematicSection[];
  plcs: SchematicPlc[];
  /** Linhas das listas, já divididas por folha. */
  lists: { sheet: number; lines: SchematicListLine[] }[];
  sheets: SchematicSheetInfo[];
}

interface Elem {
  device: string;
  order: number;
  kind: SymbolKind;
  pins: string;
  text?: string;
  nc?: boolean;
  actuator?: string;
  /** Estado que a carga produz (load.state) / que comanda o contato (contact.controlledBy). */
  state?: string;
  ctrl?: string;
  a: string[];
  b: string[];
  require?: string;
  // layout
  top: string[];
  bottom: string[];
  cols: number[];
  col: number;
  ref: string;
  sheet: number;
  pcol: number;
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
  const members = new Map<string, { component: string; terminal: string }[]>();
  for (const c of instances) {
    for (const t of registry.get(c.type).terminals) {
      const r = net(c.id, t.id);
      size.set(r, (size.get(r) ?? 0) + 1);
      members.set(r, [...(members.get(r) ?? []), { component: c.id, terminal: t.id }]);
    }
  }

  // endereço do programa de cada ponto de I/O: módulos de expansão usam a numeração
  // contínua da CPU (borne I0 do DI8 no slot 1 → I4), não o endereço local do manifesto
  const globalAddr = new Map<string, string>();
  const plc = resolvePlcSystems(project, registry);
  for (const sys of plc.systems.values()) {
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
    elems.push({ order, top: [], bottom: [], cols: [], col: -1, ref: '', sheet: 0, pcol: 0, section: -1, yTop: 0, yBottom: 0, ...e });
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
              state: b.state,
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
              ctrl: coilStateOf(m, b.controlledBy),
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

  // só desenha elementos ligados: ponta de I/O exige o próprio borne ligado; os demais, todos os
  // polos (canal livre de um driver ou contato reserva não entram no esquema)
  const wired = (r: string) => (size.get(r) ?? 0) >= 2;
  const drawn = elems.filter((e) => (e.require !== undefined ? wired(e.require) : e.a.every(wired) && (e.b.length === 0 || e.b.every(wired))));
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

  return { sections: sectionsOut, instances, net, members, plc };
}

export type BuiltSchematic = ReturnType<typeof build>;
export type BuiltSection = BuiltSchematic['sections'][number];
export type { Elem as BuiltElement, Source as BuiltSource };

/* ------------------------------ paginação ------------------------------ */

/** Faixas de colunas [from, to) por folha, sem partir elementos que ocupam várias colunas. */
function splitColumns(columns: number, elems: Elem[], perSheet: number): { from: number; to: number }[] {
  const spans = elems.filter((e) => e.cols.length > 1).map((e) => [Math.min(...e.cols), Math.max(...e.cols)] as const);
  const out: { from: number; to: number }[] = [];
  let from = 0;
  while (from < Math.max(columns, 1)) {
    let to = Math.min(from + perSheet, columns);
    if (to < columns) {
      // recua a quebra até não cortar nenhum elemento
      let t = to;
      while (t > from + 1 && spans.some(([a, b]) => a < t && b >= t)) t--;
      if (!spans.some(([a, b]) => a < t && b >= t)) to = t;
    }
    out.push({ from, to: Math.max(to, from + 1) });
    from = Math.max(to, from + 1);
  }
  return out;
}

function ranges(addresses: string[]): string[] {
  const byPrefix = new Map<string, number[]>();
  for (const a of addresses) {
    const m = /^([A-Z]+)(\d+)$/.exec(a);
    if (!m) continue;
    byPrefix.set(m[1]!, [...(byPrefix.get(m[1]!) ?? []), Number(m[2])]);
  }
  return [...byPrefix].map(([p, ns]) => {
    const lo = Math.min(...ns);
    const hi = Math.max(...ns);
    return lo === hi ? `${p}${lo}` : `${p}${lo}–${p}${hi}`;
  });
}

export interface SchematicPage {
  number: number;
  kind: SchematicSheetKind;
  title: string;
  /** Folha de circuito: seção e faixa de colunas. */
  section?: number;
  from?: number;
  to?: number;
  /** Folha de CLP: índice do CLP e faixa de linhas. */
  plc?: number;
  rowFrom?: number;
  /** Folha de listas: índice em `model.lists`. */
  list?: number;
}

/** Monta o modelo, pagina e calcula as referências cruzadas. Uso interno dos geradores. */
export function layoutSchematic(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}) {
  const built = build(project, registry);
  const pages: SchematicPage[] = [];
  const add = (p: Omit<SchematicPage, 'number'>) => {
    const page = { number: pages.length + 1, ...p };
    pages.push(page);
    return page.number;
  };

  // circuitos
  const sectionSheets: number[][] = [];
  built.sections.forEach((s, si) => {
    const parts = splitColumns(s.columns, s.elems, COLUMNS_PER_SHEET);
    const nums: number[] = [];
    parts.forEach((r, k) => {
      const n = add({ kind: 'circuit', title: parts.length > 1 ? `${s.title} (${k + 1}/${parts.length})` : s.title, section: si, from: r.from, to: r.to });
      nums.push(n);
      for (const e of s.elems) {
        if (e.col >= r.from && e.col < r.to) {
          e.sheet = n;
          e.pcol = e.col - r.from;
          e.ref = `${n}.${e.pcol + 1}`;
        }
      }
    });
    sectionSheets.push(nums);
  });
  if (!built.sections.length) add({ kind: 'circuit', title: 'Esquema elétrico' });

  // folhas de I/O dos CLPs
  const ioRef = new Map<string, string>();
  for (const s of built.sections) for (const e of s.elems) if (e.kind === 'io') ioRef.set(`${e.device}.${e.pins}`, e.ref);
  const byId = new Map(project.components.map((c) => [c.id, c]));
  const describe = (id: string) => {
    const c = byId.get(id);
    if (!c) return id;
    return c.label || (registry.has(c.type) ? registry.get(c.type).name : c.type);
  };
  const plcs: SchematicPlc[] = [];
  if (options.plcSheets !== false) {
    for (const sys of built.plc.systems.values()) {
      const cpu = byId.get(sys.cpu)!;
      const slotOf = new Map(sys.modules.map((m) => [m.id, m.slot]));
      const point = (area: SchematicPlcPoint['area'], p: { component: string; terminal: string; address: string; min?: number; max?: number; unit?: string }): SchematicPlcPoint => {
        const n = built.net(p.component, p.terminal);
        const others = (built.members.get(n) ?? []).filter((m) => m.component !== p.component);
        const devices = [...new Set(others.map((m) => m.component))];
        return {
          address: p.address,
          area,
          component: p.component,
          slot: p.component === sys.cpu ? 0 : (slotOf.get(p.component) ?? 0),
          terminal: p.terminal,
          connections: others.map((m) => `${m.component}:${m.terminal}`),
          description: devices.length ? devices.map(describe).join('; ') : 'reserva',
          ...(p.unit !== undefined ? { signal: `${p.min}–${p.max} ${p.unit}` } : {}),
          ...(ioRef.has(`${p.component}.${p.terminal}`) ? { ref: ioRef.get(`${p.component}.${p.terminal}`)! } : {}),
        };
      };
      const inputs = [...sys.digitalInputs.map((p) => point('I', p)), ...sys.analogInputs.map((p) => point('AI', p))];
      const outputs = [...sys.digitalOutputs.map((p) => point('Q', p)), ...sys.analogOutputs.map((p) => point('AQ', p))];
      const cpuName = registry.has(cpu.type) ? registry.get(cpu.type).name : cpu.type;
      const own = [...sys.digitalInputs, ...sys.digitalOutputs, ...sys.analogInputs, ...sys.analogOutputs].filter((p) => p.component === sys.cpu).map((p) => p.address);
      const modules: SchematicPlcModule[] = [
        { id: sys.cpu, name: cpuName, slot: 0, ranges: ranges(own) },
        ...sys.modules.map((m) => ({ id: m.id, name: registry.has(m.type) ? registry.get(m.type).name : m.type, slot: m.slot, ranges: ranges(m.addresses.map((a) => a.address)) })),
      ];
      const count = Math.max(1, Math.ceil(Math.max(inputs.length, outputs.length) / PLC_ROWS_PER_SHEET));
      const nums: number[] = [];
      for (let k = 0; k < count; k++) {
        nums.push(add({ kind: 'plc', title: `Folha de I/O — ${sys.cpu}${count > 1 ? ` (${k + 1}/${count})` : ''}`, plc: plcs.length, rowFrom: k * PLC_ROWS_PER_SHEET }));
      }
      plcs.push({ cpu: sys.cpu, name: cpuName, modules, inputs, outputs, sheets: nums });
    }
  }

  // listas de materiais e de fios
  const lists: { sheet: number; lines: SchematicListLine[] }[] = [];
  if (options.tables !== false) {
    const groups = new Map<string, { name: string; tags: string[] }>();
    for (const c of built.instances) {
      const m = registry.get(c.type);
      const g = groups.get(c.type) ?? { name: `${m.name} (v${m.version})`, tags: [] };
      g.tags.push(c.label ? `${c.id} "${c.label}"` : c.id);
      groups.set(c.type, g);
    }
    const all: SchematicListLine[] = [
      { kind: 'title', text: 'Lista de materiais' },
      { kind: 'header', table: 'bom' },
      ...[...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).map((g): SchematicListLine => ({ kind: 'bom', qty: g.tags.length, description: g.name, tags: g.tags.join(', ') })),
      { kind: 'gap' },
      { kind: 'title', text: 'Lista de fios' },
      { kind: 'header', table: 'wires' },
      ...project.wires.map((w): SchematicListLine => ({ kind: 'wire', id: w.id, from: `${w.from.component}:${w.from.terminal}`, to: `${w.to.component}:${w.to.terminal}`, color: w.color ?? '—', label: w.label ?? '—' })),
    ];
    const chunks: SchematicListLine[][] = [[]];
    let table: 'bom' | 'wires' = 'bom';
    for (const l of all) {
      if (l.kind === 'header') table = l.table;
      let cur = chunks[chunks.length - 1]!;
      // título/cabeçalho não ficam sozinhos no pé da folha
      const need = l.kind === 'title' ? 3 : l.kind === 'header' ? 2 : 1;
      if (cur.length + need > LIST_LINES_PER_SHEET) {
        cur = [];
        chunks.push(cur);
        if (l.kind === 'bom' || l.kind === 'wire') {
          cur.push({ kind: 'title', text: `${table === 'bom' ? 'Lista de materiais' : 'Lista de fios'} (continuação)` }, { kind: 'header', table });
        }
      }
      if (l.kind === 'gap' && !cur.length) continue;
      cur.push(l);
    }
    chunks.forEach((lines, k) => {
      const n = add({ kind: 'lists', title: `Listas de materiais e fios${chunks.length > 1 ? ` (${k + 1}/${chunks.length})` : ''}`, list: lists.length });
      lists.push({ sheet: n, lines });
    });
  }

  const model: SchematicModel = {
    sections: built.sections.map((s, si) => ({
      kind: s.kind,
      title: s.title,
      columns: s.columns,
      sheets: sectionSheets[si]!,
      elements: s.elems.map((e) => ({ device: e.device, kind: e.kind, pins: e.pins, text: e.text, nc: e.nc, actuator: e.actuator, col: e.col, sheet: e.sheet, column: e.pcol + 1, ref: e.ref })),
    })),
    plcs,
    lists,
    sheets: pages.map((p) => ({ number: p.number, kind: p.kind, title: p.title })),
  };
  return { built, pages, model };
}

/** Modelo paginado do esquema (útil para testes e para outros formatos). */
export function buildSchematicModel(project: Project, registry: SchematicRegistry, options: SchematicOptions = {}): SchematicModel {
  return layoutSchematic(project, registry, options).model;
}

/**
 * Estado da bobina que comanda um contato, para a referência cruzada do esquema. Se o contato é
 * comandado pela saída de um `timer` (relé temporizador), segue `timer.inputs` até o estado de uma
 * carga (`load`) do mesmo componente; senão, é o próprio `controlledBy`.
 */
function coilStateOf(m: ComponentManifest, controlledBy: string, seen = new Set<string>()): string {
  if (seen.has(controlledBy)) return controlledBy;
  seen.add(controlledBy);
  const timer = m.behaviors.find((b) => b.type === 'timer' && b.output === controlledBy);
  if (!timer || timer.type !== 'timer') return controlledBy;
  const loads = new Set(m.behaviors.flatMap((b) => (b.type === 'load' ? [b.state] : [])));
  for (const input of timer.inputs) {
    const st = coilStateOf(m, input, seen);
    if (loads.has(st)) return st;
  }
  return controlledBy;
}
