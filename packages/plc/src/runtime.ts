import type { PlcProgram } from '@quadrolab/core';
import type { BoolExpr, CompiledProgram, CounterKind, NumExpr, PidStmt, PlcAddressSpace, Stmt, TimerKind } from './ir';
import { compileLadder } from './ladder';
import { compileSt } from './st';

export function compileProgram(program: PlcProgram, space: PlcAddressSpace): CompiledProgram {
  return program.language === 'ladder' ? compileLadder(program.rungs, space) : compileSt(program.source, space);
}

interface TimerState {
  kind: TimerKind;
  presetMs: number;
  elapsedMs: number;
  q: boolean;
  prevIn: boolean;
  /** TOF contando após borda de descida / TP emitindo pulso. */
  running: boolean;
}

interface CounterState {
  kind: CounterKind;
  pv: number;
  cv: number;
  prevCu: boolean;
  prevCd: boolean;
  qu: boolean;
  qd: boolean;
}

interface PidState {
  sp: number;
  pv: number | null;
  out: number;
  p: number;
  i: number;
  d: number;
  pvPrev: number | null;
  /** Tempo acumulado desde o último cálculo (ms). */
  sinceMs: number;
  manual: boolean;
  enabled: boolean;
  /** PV ausente (sinal inválido): saída mantida. */
  fault: boolean;
  started: boolean;
}

export interface PlcPidSnapshot {
  sp: number;
  pv: number | null;
  out: number;
  p: number;
  i: number;
  d: number;
  manual: boolean;
  enabled: boolean;
  fault: boolean;
  outMin: number;
  outMax: number;
}

export interface PlcMemorySnapshot {
  bits: Record<string, boolean>;
  words: Record<string, number>;
  /** Memórias REAL MD (float32). Ausente em CLPs sem MD. */
  reals?: Record<string, number>;
  analog: Record<string, number | null>;
  /** Saídas analógicas AQ (unidade de engenharia). */
  aout: Record<string, number>;
  timers: Record<string, { kind: TimerKind; presetMs: number; elapsedMs: number; q: boolean }>;
  /** Contadores usados pelo programa. */
  counters?: Record<string, { kind: CounterKind; pv: number; cv: number; qu: boolean; qd: boolean }>;
  /** Malhas PID usadas pelo programa. */
  pids?: Record<string, PlcPidSnapshot>;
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
  private reals = new Map<string, number>();
  private analog = new Map<string, number | null>();
  private aout = new Map<string, number>();
  private timers = new Map<string, TimerState>();
  private counters = new Map<string, CounterState>();
  private trigs = new Map<string, { prev: boolean; q: boolean }>();
  private pids = new Map<string, PidState & { outMin: number; outMax: number }>();
  private scans = 0;

  constructor(
    readonly space: PlcAddressSpace,
    private program: CompiledProgram,
  ) {
    this.reset();
  }

  /**
   * Troca o programa (já compilado). Mantém a memória e os valores dos contadores;
   * zera temporizadores, detectores de borda e o estado interno dos PID.
   */
  load(program: CompiledProgram): void {
    this.program = program;
    this.timers.clear();
    this.trigs.clear();
    this.pids.clear();
  }

  /** Volta ao estado de partida a frio: tudo desligado. */
  reset(): void {
    this.bits = new Map(
      [...this.space.inputs, ...this.space.outputs, ...this.space.memory, ...this.space.timers, ...(this.space.counters ?? [])].map((a) => [a, false]),
    );
    this.analog = new Map(this.space.analog.map((a) => [a, null]));
    this.words = new Map((this.space.words ?? []).map((a) => [a, 0]));
    this.reals = new Map((this.space.reals ?? []).map((a) => [a, 0]));
    this.aout = new Map((this.space.analogOut ?? []).map((a) => [a, 0]));
    this.timers.clear();
    this.counters.clear();
    this.trigs.clear();
    this.pids.clear();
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
      ...(this.reals.size ? { reals: Object.fromEntries(this.reals) } : {}),
      aout: Object.fromEntries(this.aout),
      analog: Object.fromEntries(this.analog),
      timers: Object.fromEntries(
        [...this.timers].map(([k, t]) => [k, { kind: t.kind, presetMs: t.presetMs, elapsedMs: t.elapsedMs, q: t.q }]),
      ),
      counters: Object.fromEntries(
        [...this.counters].map(([k, c]) => [k, { kind: c.kind, pv: c.pv, cv: c.cv, qu: c.qu, qd: c.qd }]),
      ),
      pids: Object.fromEntries(
        [...this.pids].map(([k, s]) => [
          k,
          { sp: s.sp, pv: s.pv, out: s.out, p: s.p, i: s.i, d: s.d, manual: s.manual, enabled: s.enabled, fault: s.fault, outMin: s.outMin, outMax: s.outMax },
        ]),
      ),
      scans: this.scans,
    };
  }

  /** Escrita externa (Modbus/IHM) em memória M, word MW ou REAL MD. Entradas, saídas e timers são recusados. */
  writeExternal(addr: string, value: boolean | number): void {
    if (this.space.memory.includes(addr)) {
      if (typeof value !== 'boolean') throw new Error(`${addr} é bit`);
      this.bits.set(addr, value);
    } else if ((this.space.words ?? []).includes(addr)) {
      if (typeof value !== 'number') throw new Error(`${addr} é word`);
      this.words.set(addr, toInt16(value));
    } else if ((this.space.reals ?? []).includes(addr)) {
      if (typeof value !== 'number') throw new Error(`${addr} é REAL`);
      if (!Number.isFinite(value)) throw new Error(`${addr}: valor REAL inválido (NaN/infinito)`);
      this.reals.set(addr, toReal(value));
    } else throw new Error(`${addr} não aceita escrita externa (somente M e MW, ou REAL MD)`);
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
        case 'assignReal': {
          const v = this.num(s.e);
          if (v !== null && Number.isFinite(v)) this.reals.set(s.addr, toReal(v));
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
        case 'counter':
          this.counter(s);
          break;
        case 'trig': {
          const clk = this.bool(s.clk);
          // memória de borda começa em 0 (IEC): R_TRIG com CLK já em 1 dá pulso na 1ª varredura
          const t = this.trigs.get(s.id) ?? { prev: false, q: false };
          t.q = s.dir === 'rise' ? clk && !t.prev : !clk && t.prev;
          t.prev = clk;
          this.trigs.set(s.id, t);
          break;
        }
        case 'pid':
          this.pid(s, dt);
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
    const preset = Math.max(0, Math.round(this.num(s.pt) ?? 0));
    if (!t || t.kind !== s.kind) {
      t = { kind: s.kind, presetMs: preset, elapsedMs: 0, q: false, prevIn: false, running: false };
      this.timers.set(s.addr, t);
    }
    t.presetMs = preset;
    if (s.kind === 'ton') {
      // conta a partir do scan seguinte à borda de subida
      t.elapsedMs = input ? (t.prevIn ? Math.min(t.elapsedMs + dt, t.presetMs) : 0) : 0;
      t.q = input && t.elapsedMs >= t.presetMs;
    } else if (s.kind === 'tof') {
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
    } else {
      // TP: pulso de duração fixa na borda de subida; nova borda durante o pulso é ignorada
      if (t.running) {
        t.elapsedMs = Math.min(t.elapsedMs + dt, t.presetMs);
        if (t.elapsedMs >= t.presetMs) {
          t.running = false;
          t.q = false;
        }
      } else if (input && !t.prevIn) {
        t.elapsedMs = 0;
        t.running = t.presetMs > 0;
        t.q = t.running;
      } else {
        t.q = false;
        // ET fica em PT até IN cair (IEC 61131-3)
        if (!input) t.elapsedMs = 0;
      }
    }
    t.prevIn = input;
    this.bits.set(s.addr, t.q);
  }

  private counter(s: Extract<Stmt, { k: 'counter' }>): void {
    const cu = this.bool(s.cu);
    const cd = this.bool(s.cd);
    const r = this.bool(s.r);
    const ld = this.bool(s.ld);
    const pv = toInt16(this.num(s.pv) ?? 0);
    let c = this.counters.get(s.addr);
    if (!c || c.kind !== s.kind) {
      // memória de borda começa em 0 (IEC): entrada já em 1 na 1ª varredura conta
      c = { kind: s.kind, pv, cv: c?.cv ?? 0, prevCu: false, prevCd: false, qu: false, qd: false };
      this.counters.set(s.addr, c);
    }
    c.pv = pv;
    const up = cu && !c.prevCu;
    const down = cd && !c.prevCd;
    if (s.kind === 'ctu') {
      if (r) c.cv = 0;
      else if (up && c.cv < 32767) c.cv++;
    } else if (s.kind === 'ctd') {
      if (ld) c.cv = pv;
      else if (down && c.cv > -32768) c.cv--;
    } else if (r) c.cv = 0;
    else if (ld) c.cv = pv;
    else if (up !== down) {
      // CU e CD na mesma varredura se anulam
      if (up && c.cv < 32767) c.cv++;
      if (down && c.cv > -32768) c.cv--;
    }
    c.prevCu = cu;
    c.prevCd = cd;
    c.qu = c.cv >= c.pv;
    c.qd = c.cv <= 0;
    this.bits.set(s.addr, s.kind === 'ctd' ? c.qd : c.qu);
  }

  /**
   * PID posicional, determinístico: calcula a cada sampleMs de tempo virtual (soma dos dt).
   * P = Kp·e; I += Kp·e·T/Ti; D = −Kp·Td·ΔPV/T (derivada na medição, sem "chute" no SP).
   * Anti-windup por integrador limitado: com a saída saturada, I fica restrito ao que cabe na faixa.
   * Manual: saída = valor manual (limitado) e I acompanha para retorno sem degrau.
   */
  private pid(s: PidStmt, dt: number): void {
    let st = this.pids.get(s.addr);
    if (!st) {
      st = {
        sp: 0, pv: null, out: 0, p: 0, i: 0, d: 0, pvPrev: null, sinceMs: 0, manual: false, enabled: false, fault: false, started: false,
        outMin: s.outMin, outMax: s.outMax,
      };
      this.pids.set(s.addr, st);
    }
    st.outMin = s.outMin;
    st.outMax = s.outMax;
    st.enabled = this.bool(s.en);
    if (!st.enabled) return; // congelado: não calcula nem escreve
    st.sinceMs += dt;
    if (st.started && st.sinceMs < s.sampleMs) return;
    const T = st.started ? st.sinceMs / 1000 : 0;
    st.sinceMs = 0;
    st.started = true;

    const sp = this.num(s.sp);
    const pv = this.num(s.pv);
    st.pv = pv;
    if (sp !== null) st.sp = sp;
    const clamp = (v: number) => Math.min(s.outMax, Math.max(s.outMin, v));
    st.manual = this.bool(s.manual);
    if (pv === null || sp === null || !Number.isFinite(pv)) {
      st.fault = true;
      st.pvPrev = null;
      if (!st.manual) return; // sem medição: mantém a saída
    } else st.fault = false;

    const kp = this.num(s.kp) ?? 0;
    const ti = this.num(s.ti) ?? 0;
    const td = this.num(s.td) ?? 0;
    const sign = s.invert ? -1 : 1;
    if (pv !== null && sp !== null) {
      const e = sign * (sp - pv);
      st.p = kp * e;
      st.d = T > 0 && td > 0 && st.pvPrev !== null ? -sign * kp * td * (pv - st.pvPrev) / T : 0;
      if (!st.manual && ti > 0 && T > 0) st.i += (kp * e * T) / ti;
      st.pvPrev = pv;
    }
    if (st.manual) {
      st.out = clamp(this.num(s.manualValue) ?? st.out);
      st.i = st.out - st.p - st.d; // retorno sem degrau
    } else {
      // anti-windup: integral limitada ao que ainda cabe na faixa da saída
      st.i = ti > 0 ? Math.min(Math.max(st.i, s.outMin - st.p - st.d), s.outMax - st.p - st.d) : 0;
      st.out = clamp(st.p + st.i + st.d);
    }
    if (s.out.k === 'aq') this.aout.set(s.out.addr, st.out);
    else if (s.out.k === 'real') this.reals.set(s.out.addr, toReal(st.out));
    else this.words.set(s.out.addr, toInt16(st.out));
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
      case 'trigQ':
        return this.trigs.get(e.id)?.q === true;
      case 'ctrQd':
        return this.counters.get(e.addr)?.qd ?? true;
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
      case 'real':
        return this.reals.get(e.addr) ?? 0;
      case 'aq':
        return this.aout.get(e.addr) ?? 0;
      case 'et':
        return this.timers.get(e.addr)?.elapsedMs ?? 0;
      case 'cv':
        return this.counters.get(e.addr)?.cv ?? 0;
      case 'pidOut':
        return this.pids.get(e.addr)?.out ?? 0;
      case 'fn': {
        const xs = e.args.map((a) => this.num(a));
        if (xs.some((x) => x === null)) return null;
        const v = xs as number[];
        switch (e.fn) {
          case 'min': return Math.min(v[0]!, v[1]!);
          case 'max': return Math.max(v[0]!, v[1]!);
          case 'abs': return Math.abs(v[0]!);
          case 'limit': return Math.min(Math.max(v[1]!, v[0]!), v[2]!);
        }
      }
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

/** Arredonda para REAL (float32 IEEE-754), como guardado no CLP e exposto no Modbus; satura em ±3,4e38. */
export function toReal(v: number): number {
  const f = Math.fround(v);
  if (Number.isFinite(f)) return f;
  return f > 0 ? 3.4028234663852886e38 : -3.4028234663852886e38;
}

/** Arredonda e satura em INT16 (-32768..32767), como um MOVE para INT num CLP. */
export function toInt16(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(v)));
}
