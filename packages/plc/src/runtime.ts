import type { PlcProgram } from '@quadrolab/core';
import type { BoolExpr, CompiledProgram, NumExpr, PlcAddressSpace, Stmt } from './ir';
import { compileLadder } from './ladder';
import { compileSt } from './st';

export function compileProgram(program: PlcProgram, space: PlcAddressSpace): CompiledProgram {
  return program.language === 'ladder' ? compileLadder(program.rungs, space) : compileSt(program.source, space);
}

interface TimerState {
  kind: 'ton' | 'tof';
  presetMs: number;
  elapsedMs: number;
  q: boolean;
  prevIn: boolean;
  /** TOF contando após borda de descida. */
  running: boolean;
}

export interface PlcMemorySnapshot {
  bits: Record<string, boolean>;
  words: Record<string, number>;
  analog: Record<string, number | null>;
  /** Saídas analógicas AQ (unidade de engenharia). */
  aout: Record<string, number>;
  timers: Record<string, { kind: 'ton' | 'tof'; presetMs: number; elapsedMs: number; q: boolean }>;
  scans: number;
}

/**
 * Executa um programa compilado em ciclos de varredura:
 *   1) copia entradas para a imagem  2) executa a IR em ordem  3) devolve as saídas.
 * Determinístico: o tempo só avança pelo dt informado em cada scan.
 */
export class PlcRuntime {
  private bits = new Map<string, boolean>();
  private words = new Map<string, number>();
  private analog = new Map<string, number | null>();
  private aout = new Map<string, number>();
  private timers = new Map<string, TimerState>();
  private scans = 0;

  constructor(
    readonly space: PlcAddressSpace,
    private program: CompiledProgram,
  ) {
    this.reset();
  }

  /** Troca o programa (já compilado). Mantém a memória, zera temporizadores. */
  load(program: CompiledProgram): void {
    this.program = program;
    this.timers.clear();
  }

  /** Volta ao estado de partida a frio: tudo desligado. */
  reset(): void {
    this.bits = new Map(
      [...this.space.inputs, ...this.space.outputs, ...this.space.memory, ...this.space.timers].map((a) => [a, false]),
    );
    this.analog = new Map(this.space.analog.map((a) => [a, null]));
    this.words = new Map((this.space.words ?? []).map((a) => [a, 0]));
    this.aout = new Map((this.space.analogOut ?? []).map((a) => [a, 0]));
    this.timers.clear();
    this.scans = 0;
  }

  /** Um ciclo de varredura. Retorna o estado de cada saída Q. */
  scan(dtMs: number, inputs: Record<string, boolean>, analog: Record<string, number | null>): Record<string, boolean> {
    for (const a of this.space.inputs) this.bits.set(a, inputs[a] === true);
    for (const a of this.space.analog) this.analog.set(a, analog[a] ?? null);
    this.exec(this.program.statements, dtMs);
    this.scans++;
    return this.outputs();
  }

  outputs(): Record<string, boolean> {
    return Object.fromEntries(this.space.outputs.map((q) => [q, this.bits.get(q) === true]));
  }

  /** Valores das saídas analógicas AQ (unidade de engenharia, sem limitar à faixa). */
  analogOutputs(): Record<string, number> {
    return Object.fromEntries(this.aout);
  }

  snapshot(): PlcMemorySnapshot {
    return {
      bits: Object.fromEntries(this.bits),
      words: Object.fromEntries(this.words),
      aout: Object.fromEntries(this.aout),
      analog: Object.fromEntries(this.analog),
      timers: Object.fromEntries(
        [...this.timers].map(([k, t]) => [k, { kind: t.kind, presetMs: t.presetMs, elapsedMs: t.elapsedMs, q: t.q }]),
      ),
      scans: this.scans,
    };
  }

  /** Escrita externa (Modbus/IHM) em memória M ou word MW. Entradas, saídas e timers são recusados. */
  writeExternal(addr: string, value: boolean | number): void {
    if (this.space.memory.includes(addr)) {
      if (typeof value !== 'boolean') throw new Error(`${addr} é bit`);
      this.bits.set(addr, value);
    } else if ((this.space.words ?? []).includes(addr)) {
      if (typeof value !== 'number') throw new Error(`${addr} é word`);
      this.words.set(addr, toInt16(value));
    } else throw new Error(`${addr} não aceita escrita externa (somente M e MW)`);
  }

  private exec(stmts: Stmt[], dt: number): void {
    for (const s of stmts) {
      switch (s.k) {
        case 'assign':
          this.bits.set(s.addr, this.bool(s.e));
          break;
        case 'assignNum': {
          const v = this.num(s.e);
          if (v !== null) this.words.set(s.addr, toInt16(v)); // expressão inválida (sinal ausente): mantém o valor
          break;
        }
        case 'assignAq': {
          const v = this.num(s.e);
          if (v !== null && Number.isFinite(v)) this.aout.set(s.addr, v);
          break;
        }
        case 'set':
          if (this.bool(s.e)) this.bits.set(s.addr, true);
          break;
        case 'reset':
          if (this.bool(s.e)) this.bits.set(s.addr, false);
          break;
        case 'timer':
          this.timer(s, this.bool(s.in), dt);
          break;
        case 'if': {
          const hit = s.branches.find((b) => this.bool(b.cond));
          this.exec(hit ? hit.body : s.otherwise, dt);
          break;
        }
      }
    }
  }

  private timer(s: Extract<Stmt, { k: 'timer' }>, input: boolean, dt: number): void {
    let t = this.timers.get(s.addr);
    if (!t || t.kind !== s.kind) {
      t = { kind: s.kind, presetMs: s.presetMs, elapsedMs: 0, q: false, prevIn: false, running: false };
      this.timers.set(s.addr, t);
    }
    t.presetMs = s.presetMs;
    if (s.kind === 'ton') {
      // conta a partir do scan seguinte à borda de subida
      t.elapsedMs = input ? (t.prevIn ? Math.min(t.elapsedMs + dt, t.presetMs) : 0) : 0;
      t.q = input && t.elapsedMs >= t.presetMs;
    } else {
      if (input) {
        t.q = true;
        t.elapsedMs = 0;
        t.running = false;
      } else if (t.prevIn) {
        t.running = true;
        t.elapsedMs = 0;
        t.q = t.presetMs > 0;
      } else if (t.running) {
        t.elapsedMs = Math.min(t.elapsedMs + dt, t.presetMs);
        t.q = t.elapsedMs < t.presetMs;
        if (!t.q) t.running = false;
      }
    }
    t.prevIn = input;
    this.bits.set(s.addr, t.q);
  }

  private bool(e: BoolExpr): boolean {
    switch (e.k) {
      case 'bit':
        return this.bits.get(e.addr) === true;
      case 'lit':
        return e.v;
      case 'not':
        return !this.bool(e.e);
      case 'and':
        return e.es.every((x) => this.bool(x));
      case 'or':
        return e.es.some((x) => this.bool(x));
      case 'xor':
        return this.bool(e.a) !== this.bool(e.b);
      case 'valid':
        return this.analog.get(e.addr) != null;
      case 'cmp': {
        const a = this.num(e.a);
        const b = this.num(e.b);
        if (a === null || b === null) return false; // sinal ausente: comparação falsa
        switch (e.op) {
          case '>': return a > b;
          case '>=': return a >= b;
          case '<': return a < b;
          case '<=': return a <= b;
          case '==': return a === b;
          case '<>': return a !== b;
        }
      }
    }
  }

  private num(e: NumExpr): number | null {
    switch (e.k) {
      case 'num':
        return e.v;
      case 'ana':
        return this.analog.get(e.addr) ?? null;
      case 'word':
        return this.words.get(e.addr) ?? 0;
      case 'aq':
        return this.aout.get(e.addr) ?? 0;
      case 'et':
        return this.timers.get(e.addr)?.elapsedMs ?? 0;
      case 'neg': {
        const v = this.num(e.e);
        return v === null ? null : -v;
      }
      case 'bin': {
        const a = this.num(e.a);
        const b = this.num(e.b);
        if (a === null || b === null) return null;
        switch (e.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? null : a / b;
        }
      }
    }
  }
}

/** Arredonda e satura em INT16 (-32768..32767), como um MOVE para INT num CLP. */
export function toInt16(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(v)));
}
