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
  | { k: 'valid'; addr: string };

export type NumExpr =
  | { k: 'ana'; addr: string }
  | { k: 'word'; addr: string }
  | { k: 'aq'; addr: string }
  | { k: 'et'; addr: string }
  | { k: 'num'; v: number }
  | { k: 'neg'; e: NumExpr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: NumExpr; b: NumExpr };

export type Stmt =
  | { k: 'assign'; addr: string; e: BoolExpr }
  | { k: 'assignNum'; addr: string; e: NumExpr }
  /** Saída analógica AQ: valor em unidade de engenharia (sem arredondar). */
  | { k: 'assignAq'; addr: string; e: NumExpr }
  | { k: 'set'; addr: string; e: BoolExpr }
  | { k: 'reset'; addr: string; e: BoolExpr }
  | { k: 'timer'; kind: 'ton' | 'tof'; addr: string; in: BoolExpr; presetMs: number }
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
  /** Saídas analógicas AQ0.. (opcional). */
  analogOut?: string[];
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
  private readonly aq: Set<string>;

  constructor(readonly space: PlcAddressSpace) {
    this.readable = new Set([...space.inputs, ...space.outputs, ...space.memory, ...space.timers]);
    this.writable = new Set([...space.outputs, ...space.memory]);
    this.timers = new Set(space.timers);
    this.analog = new Set(space.analog);
    this.words = new Set(space.words ?? []);
    this.aq = new Set(space.analogOut ?? []);
  }

  isAnalogOut(a: string) {
    return this.aq.has(a);
  }

  isWord(a: string) {
    return this.words.has(a);
  }
  /** Valor numérico legível: analógica ou word. */
  isNumeric(a: string) {
    return this.analog.has(a) || this.words.has(a) || this.aq.has(a);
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

  describe(): string {
    const s = this.space;
    const r = (xs: string[]) => (xs.length ? `${xs[0]}..${xs[xs.length - 1]}` : '—');
    return `entradas ${r(s.inputs)}, saídas ${r(s.outputs)}, memórias ${r(s.memory)}, words ${r(s.words ?? [])}, temporizadores ${r(s.timers)}, analógicas ${r(s.analog)}${s.analogOut?.length ? `, saídas analógicas ${r(s.analogOut)}` : ''}`;
  }
}

/** Verifica que cada temporizador é chamado em um único lugar do programa. */
export function checkTimerUniqueness(stmts: Stmt[], issues: CompileIssue[], where: (addr: string) => CompileIssue) {
  const seen = new Set<string>();
  const walk = (ss: Stmt[]) => {
    for (const s of ss) {
      if (s.k === 'timer') {
        if (seen.has(s.addr)) issues.push({ ...where(s.addr), message: `temporizador ${s.addr} usado em mais de um lugar` });
        seen.add(s.addr);
      } else if (s.k === 'if') {
        s.branches.forEach((b) => walk(b.body));
        walk(s.otherwise);
      }
    }
  };
  walk(stmts);
}
