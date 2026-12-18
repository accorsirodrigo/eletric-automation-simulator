/**
 * Representação intermediária (IR) comum a todas as linguagens do CLP.
 * Ladder e Structured Text compilam para cá; o runtime só executa IR.
 */
import type { CompareOp } from '@quadrolab/core';

export type BoolExpr =
  | { k: 'bit'; addr: string }
  | { k: 'lit'; v: boolean }
  | { k: 'not'; e: BoolExpr }
  | { k: 'and'; es: BoolExpr[] }
  | { k: 'or'; es: BoolExpr[] }
  | { k: 'xor'; a: BoolExpr; b: BoolExpr }
  | { k: 'cmp'; op: CompareOp; a: NumExpr; b: NumExpr }
  | { k: 'valid'; addr: string }
  /** Saída Q de um detector de borda (R_TRIG/F_TRIG, contato P/N), calculada pelo Stmt 'trig'. */
  | { k: 'trigQ'; id: string }
  /** Saída QD de um contador CTUD/CTD (CV <= 0). */
  | { k: 'ctrQd'; addr: string };

export type NumExpr =
  | { k: 'ana'; addr: string }
  | { k: 'word'; addr: string }
  /** Memória REAL (float32) MDx. */
  | { k: 'real'; addr: string }
  | { k: 'aq'; addr: string }
  | { k: 'et'; addr: string }
  /** Valor atual (CV) de um contador. */
  | { k: 'cv'; addr: string }
  /** Saída atual de uma malha PID. */
  | { k: 'pidOut'; addr: string }
  | { k: 'num'; v: number }
  | { k: 'neg'; e: NumExpr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: NumExpr; b: NumExpr }
  /** Funções puras: min/max(a, b), limit(mn, x, mx) (ordem IEC), abs(x). */
  | { k: 'fn'; fn: 'min' | 'max' | 'limit' | 'abs'; args: NumExpr[] };

export type TimerKind = 'ton' | 'tof' | 'tp';
export type CounterKind = 'ctu' | 'ctd' | 'ctud';

/** Destino numérico: word MW (INT16 saturado), REAL MD (float32) ou saída analógica AQ (unidade de engenharia). */
export interface NumTarget {
  k: 'word' | 'real' | 'aq';
  addr: string;
}

export interface PidStmt {
  k: 'pid';
  addr: string;
  /** Habilita a malha; falso = congela (não calcula nem escreve). */
  en: BoolExpr;
  sp: NumExpr;
  pv: NumExpr;
  out: NumTarget;
  kp: NumExpr;
  /** Segundos; <= 0 desliga a integral. */
  ti: NumExpr;
  /** Segundos; <= 0 desliga a derivativa. */
  td: NumExpr;
  /** Intervalo entre cálculos (ms); 0 = toda varredura. */
  sampleMs: number;
  outMin: number;
  outMax: number;
  manual: BoolExpr;
  manualValue: NumExpr;
  invert: boolean;
}

export type Stmt =
  | { k: 'assign'; addr: string; e: BoolExpr }
  | { k: 'assignNum'; addr: string; e: NumExpr }
  /** Saída analógica AQ: valor em unidade de engenharia (sem arredondar). */
  | { k: 'assignAq'; addr: string; e: NumExpr }
  /** Memória REAL MD: arredonda para float32 (sem saturar em INT16). */
  | { k: 'assignReal'; addr: string; e: NumExpr }
  | { k: 'set'; addr: string; e: BoolExpr }
  | { k: 'reset'; addr: string; e: BoolExpr }
  /** Temporizador; pt = tempo programado em ms (constante ou expressão, ex.: MW3). */
  | { k: 'timer'; kind: TimerKind; addr: string; in: BoolExpr; pt: NumExpr }
  /** Contador; entradas ausentes = FALSE. O bit Cx recebe Q (CTU/CTD) ou QU (CTUD). */
  | { k: 'counter'; kind: CounterKind; addr: string; cu: BoolExpr; cd: BoolExpr; r: BoolExpr; ld: BoolExpr; pv: NumExpr }
  /** Detector de borda: avalia clk e guarda Q (um scan) para trigQ(id). */
  | { k: 'trig'; id: string; dir: 'rise' | 'fall'; clk: BoolExpr }
  | PidStmt
  | { k: 'if'; branches: { cond: BoolExpr; body: Stmt[] }[]; otherwise: Stmt[] };

export interface CompiledProgram {
  language: 'ladder' | 'st';
  statements: Stmt[];
}

/** Endereços disponíveis no CLP (derivados do manifesto). */
export interface PlcAddressSpace {
  inputs: string[];
  outputs: string[];
  analog: string[];
  memory: string[];
  timers: string[];
  /** Words INT16 MW0.. (opcional). */
  words?: string[];
  /** Memórias REAL (float32) MD0.. (opcional). */
  reals?: string[];
  /** Saídas analógicas AQ0.. (opcional). */
  analogOut?: string[];
  /** Contadores C0.. (opcional). */
  counters?: string[];
  /** Malhas PID0.. (opcional). */
  pids?: string[];
}

export interface CompileIssue {
  message: string;
  line?: number;
  /** Índice da rede Ladder (0-based). */
  rung?: number;
}

export class PlcCompileError extends Error {
  constructor(public readonly issues: CompileIssue[]) {
    super(
      'Programa inválido:\n' +
        issues
          .map((i) => ` - ${i.line !== undefined ? `linha ${i.line}: ` : i.rung !== undefined ? `rede ${i.rung + 1}: ` : ''}${i.message}`)
          .join('\n'),
    );
    this.name = 'PlcCompileError';
  }
}

export class AddressChecker {
  private readonly readable: Set<string>;
  private readonly writable: Set<string>;
  private readonly timers: Set<string>;
  private readonly analog: Set<string>;
  private readonly words: Set<string>;
  private readonly reals: Set<string>;
  private readonly aq: Set<string>;
  private readonly counters: Set<string>;
  private readonly pids: Set<string>;

  constructor(readonly space: PlcAddressSpace) {
    this.readable = new Set([...space.inputs, ...space.outputs, ...space.memory, ...space.timers, ...(space.counters ?? [])]);
    this.counters = new Set(space.counters ?? []);
    this.pids = new Set(space.pids ?? []);
    this.writable = new Set([...space.outputs, ...space.memory]);
    this.timers = new Set(space.timers);
    this.analog = new Set(space.analog);
    this.words = new Set(space.words ?? []);
    this.reals = new Set(space.reals ?? []);
    this.aq = new Set(space.analogOut ?? []);
  }

  isAnalogOut(a: string) {
    return this.aq.has(a);
  }

  isWord(a: string) {
    return this.words.has(a);
  }
  isReal(a: string) {
    return this.reals.has(a);
  }
  /** Valor numérico legível: analógica, word, REAL ou saída analógica. */
  isNumeric(a: string) {
    return this.analog.has(a) || this.words.has(a) || this.reals.has(a) || this.aq.has(a);
  }

  isBit(a: string) {
    return this.readable.has(a);
  }
  isWritable(a: string) {
    return this.writable.has(a);
  }
  isTimer(a: string) {
    return this.timers.has(a);
  }
  isAnalog(a: string) {
    return this.analog.has(a);
  }
  isCounter(a: string) {
    return this.counters.has(a);
  }
  isPid(a: string) {
    return this.pids.has(a);
  }

  /**
   * Operando numérico legível por nome: AIx, MWx, MDx, AQx, Tx.ET, Cx.CV ou
   * PIDx.OUT. Retorna undefined se não for um valor numérico deste CLP.
   */
  numeric(a: string): NumExpr | undefined {
    const [base = '', member] = a.split('.');
    if (member === undefined) {
      if (this.analog.has(a)) return { k: 'ana', addr: a };
      if (this.words.has(a)) return { k: 'word', addr: a };
      if (this.reals.has(a)) return { k: 'real', addr: a };
      if (this.aq.has(a)) return { k: 'aq', addr: a };
      return undefined;
    }
    if (member === 'ET' && this.timers.has(base)) return { k: 'et', addr: base };
    if (member === 'CV' && this.counters.has(base)) return { k: 'cv', addr: base };
    if (member === 'OUT' && this.pids.has(base)) return { k: 'pidOut', addr: base };
    return undefined;
  }

  /** Destino numérico gravável (MWx, MDx ou AQx). */
  numTarget(a: string): NumTarget | undefined {
    if (this.words.has(a)) return { k: 'word', addr: a };
    if (this.reals.has(a)) return { k: 'real', addr: a };
    if (this.aq.has(a)) return { k: 'aq', addr: a };
    return undefined;
  }

  describe(): string {
    const s = this.space;
    const r = (xs: string[]) => (xs.length ? `${xs[0]}..${xs[xs.length - 1]}` : '—');
    return `entradas ${r(s.inputs)}, saídas ${r(s.outputs)}, memórias ${r(s.memory)}, words ${r(s.words ?? [])}${s.reals?.length ? `, REAL ${r(s.reals)}` : ''}, temporizadores ${r(s.timers)}${s.counters?.length ? `, contadores ${r(s.counters)}` : ''}${s.pids?.length ? `, PID ${r(s.pids)}` : ''}, analógicas ${r(s.analog)}${s.analogOut?.length ? `, saídas analógicas ${r(s.analogOut)}` : ''}`;
  }
}

const INSTANCE_LABEL = { timer: 'temporizador', counter: 'contador', pid: 'malha PID', trig: 'detector de borda' } as const;

/**
 * Verifica que cada instância com estado (temporizador, contador, PID, detector de borda)
 * é chamada em um único lugar do programa.
 */
export function checkInstanceUniqueness(stmts: Stmt[], issues: CompileIssue[], where: (addr: string) => CompileIssue) {
  const seen = new Set<string>();
  const walk = (ss: Stmt[]) => {
    for (const s of ss) {
      if (s.k === 'timer' || s.k === 'counter' || s.k === 'pid' || s.k === 'trig') {
        const id = s.k === 'trig' ? s.id : s.addr;
        if (seen.has(id)) issues.push({ ...where(id), message: `${INSTANCE_LABEL[s.k]} ${id} usado em mais de um lugar` });
        seen.add(id);
      } else if (s.k === 'if') {
        s.branches.forEach((b) => walk(b.body));
        walk(s.otherwise);
      }
    }
  };
  walk(stmts);
}

