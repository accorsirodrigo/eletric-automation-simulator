/**
 * Importa projetos do protótipo QuadroLab v0.5 (JSON exportado ou localStorage "quadroLab-v2").
 * Todos os 23 tipos são suportados, incluindo o programa Ladder do CLP.
 */
import {
  PROJECT_FORMAT_VERSION,
  type CompareOp,
  type ComponentInstance,
  type LadderContact,
  type LadderRung,
  type Project,
  type Wire,
} from './types';

/** Formato do programa Ladder salvo pelo protótipo. */
export interface V05Rung {
  comment?: string;
  branches: { addr: string; kind: 'no' | 'nc' | 'ge' | 'le' | 'gt' | 'lt'; threshold?: number }[][];
  out: { kind: 'coil' | 'set' | 'reset' | 'ton'; addr: string; ms?: number };
}

export interface V05Component {
  id: string;
  type: string;
  tag: string;
  x: number;
  y: number;
  state?: boolean;
  pos?: number;
  value?: number;
  program?: V05Rung[];
}

export interface V05Model {
  name?: string;
  components: V05Component[];
  wires: { id: string; a: string; b: string; color?: string }[];
  board?: { width: number; height: number; rails?: { id: string; x: number; y: number; length: number; orientation: 'h' | 'v' }[] };
}

/** tipo v0.5 → id do manifesto 1.0 */
export const V05_TYPE_MAP: Record<string, string> = {
  dc: 'power-supply-24vdc',
  ac: 'three-phase-supply-380vac',
  breaker1: 'circuit-breaker-1p',
  breaker2: 'circuit-breaker-2p',
  breaker3: 'circuit-breaker-3p',
  breaker4: 'circuit-breaker-4p',
  motorbreaker: 'motor-protective-breaker-3p',
  overload: 'thermal-overload-relay',
  no: 'pushbutton-no',
  nc: 'pushbutton-nc',
  emergency: 'emergency-stop-nc',
  selector: 'selector-switch-3pos',
  toggle: 'toggle-switch-no',
  contact2: 'contactor-2p-24vdc',
  contact3: 'contactor-3p-24vdc',
  relay: 'relay-24vdc-1no1nc',
  lamp: 'pilot-lamp-24vdc-green',
  motor: 'motor-3ph',
  terminal: 'terminal-block-2',
  bus: 'distribution-block-4',
  plc: 'plc-generic-4di4do',
  sensorV: 'analog-source-0-10v',
  sensorMA: 'analog-source-4-20ma',
};

const CMP: Record<string, CompareOp> = { ge: '>=', le: '<=', gt: '>', lt: '<' };

/** Converte o Ladder do protótipo para o formato 1.0. */
export function convertV05Ladder(rungs: V05Rung[], tag: string, warnings: string[]): LadderRung[] {
  const out: LadderRung[] = [];
  rungs.forEach((r, i) => {
    const branches = r.branches
      .filter((b) => b.length > 0)
      .map((b) =>
        b.map((c): LadderContact =>
          c.kind === 'no' || c.kind === 'nc'
            ? { kind: c.kind, address: c.addr }
            : { kind: 'compare', address: c.addr, op: CMP[c.kind]!, value: c.threshold ?? 0 },
        ),
      );
    if (!branches.length) {
      warnings.push(`${tag}: rede ${i + 1} sem contatos ignorada`);
      return;
    }
    const o = r.out;
    out.push({
      ...(r.comment ? { comment: r.comment } : {}),
      branches,
      output: o.kind === 'ton' ? { kind: 'ton', address: o.addr, presetMs: o.ms ?? 0 } : { kind: o.kind, address: o.addr },
    });
  });
  return out;
}

const TERMINAL_RENAME: Record<string, Record<string, string>> = {
  dc: { '+24': 'L+', '0V': 'M' },
};

/** Estado persistido no v0.5 (d.state / d.pos) → estado inicial no manifesto 1.0. */
function initialStates(d: V05Component): Record<string, boolean | number> | undefined {
  switch (d.type) {
    case 'breaker1':
    case 'breaker2':
    case 'breaker3':
    case 'breaker4':
    case 'motorbreaker':
      return { on: d.state !== false };
    case 'overload':
      return d.state ? { tripped: true } : undefined;
    case 'emergency':
      return d.state ? { latched: true } : undefined;
    case 'toggle':
      return d.state ? { on: true } : undefined;
    case 'selector':
      return d.pos ? { position: d.pos } : undefined;
    case 'sensorV':
    case 'sensorMA':
      return typeof d.value === 'number' ? { value: d.value } : undefined;
    default:
      return undefined; // botões momentâneos voltam ao repouso
  }
}

export function importPrototypeV05(input: V05Model): { project: Project; warnings: string[] } {
  const warnings: string[] = [];
  const idMap = new Map<string, { tag: string; type: string }>();
  const usedTags = new Set<string>();
  const components: ComponentInstance[] = [];

  for (const d of input.components) {
    const type = V05_TYPE_MAP[d.type];
    if (!type) {
      warnings.push(`${d.tag}: tipo desconhecido "${d.type}" ignorado`);
      continue;
    }
    let tag = (d.tag || d.id).trim().replace(/\s+/g, '_');
    if (usedTags.has(tag)) {
      let n = 2;
      while (usedTags.has(`${tag}_${n}`)) n++;
      warnings.push(`tag duplicada "${tag}" renomeada para "${tag}_${n}"`);
      tag = `${tag}_${n}`;
    }
    usedTags.add(tag);
    idMap.set(d.id, { tag, type: d.type });
    const states = initialStates(d);
    const instance: ComponentInstance = { id: tag, type, position: { x: d.x, y: d.y }, ...(states ? { states } : {}) };
    if (d.type === 'plc') instance.program = { language: 'ladder', rungs: convertV05Ladder(d.program ?? [], tag, warnings) };
    components.push(instance);
  }

  const wires: Wire[] = [];
  const split = (k: string) => {
    const i = k.indexOf(':');
    const comp = idMap.get(k.slice(0, i));
    if (i < 0 || !comp) return undefined;
    const raw = k.slice(i + 1);
    return { component: comp.tag, terminal: TERMINAL_RENAME[comp.type]?.[raw] ?? raw };
  };
  for (const w of input.wires) {
    const from = split(w.a);
    const to = split(w.b);
    if (!from || !to) {
      warnings.push(`fio ${w.id} ignorado (liga componente não importado)`);
      continue;
    }
    wires.push({ id: w.id, from, to, ...(w.color ? { color: w.color } : {}) });
  }

  const project: Project = {
    formatVersion: PROJECT_FORMAT_VERSION,
    name: input.name?.trim() || 'Projeto importado (v0.5)',
    components,
    wires,
  };
  if (input.board) {
    project.board = {
      widthMm: input.board.width,
      heightMm: input.board.height,
      rails: (input.board.rails ?? []).map((r) => ({ id: r.id, x: r.x, y: r.y, length: r.length, orientation: r.orientation })),
    };
  }
  return { project, warnings };
}
