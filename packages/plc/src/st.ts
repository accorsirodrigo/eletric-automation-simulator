/**
 * Subconjunto de Structured Text (IEC 61131-3) → IR.
 *
 *   VAR  T1 : TOF;  END_VAR            (* opcional: tipo dos temporizadores; padrão TON *)
 *   Q0 := (I1 OR Q0) AND I0;           (* atribuição de bit *)
 *   IF AI0 >= 7.0 THEN Q1 := TRUE; ELSIF NOT I2 THEN Q1 := FALSE; ELSE ... END_IF;
 *   T0(IN := I3, PT := T#2s);          (* chamada de temporizador *)
 *   Q2 := T0.Q;   M0 := T0.ET > 500;   (* saída e tempo decorrido em ms *)
 *   M1 := VALID(AI1);                  (* sinal analógico presente/dentro da faixa *)
 *   MW0 := (AI1 - 4.0) * 1000 / 16;    (* word INT16: arredonda e satura em -32768..32767 *)
 *   IF AI0 * 100 > MW1 THEN ...        (* MW1 pode ser um setpoint escrito via Modbus *)
 *   AQ0 := MW2 / 100.0;                (* saída analógica em unidade de engenharia (V, mA) *)
 *   MD0 := SCALE(AI1, 4, 20, 0, 100);  (* REAL (float32): casas decimais sem escalar por MW *)
 *
 * Blocos com estado (declarados em VAR; temporizador sem VAR = TON, contador sem VAR = CTU):
 *   VAR T1 : TP; C0 : CTU; C1 : CTUD; Borda : R_TRIG; PID0 : PID; END_VAR
 *   T1(IN := I0, PT := MW3);           (* PT em ms: T#.. ou expressão *)
 *   C0(CU := I0, R := I1, PV := 10);   Q0 := C0.Q;  MW4 := C0.CV;
 *   C1(CU := I0, CD := I2, R := I1, LD := I3, PV := 5);   C1.QU / C1.QD
 *   Borda(CLK := I0);  IF Borda.Q THEN ... END_IF;       (* R_TRIG/F_TRIG: nome livre *)
 *   PID0(SP := MW0 / 10.0, PV := AI1, KP := 2.0, TI := 8.0, TD := 0, CYCLE := T#100ms,
 *        OUT_MIN := 4, OUT_MAX := 20, MAN := I3, MAN_VAL := 12, INVERT := FALSE, OUT => AQ0);
 *   Funções: MIN(a, b), MAX(a, b), LIMIT(mn, x, mx), ABS(x), SCALE(x, inMin, inMax, outMin, outMax).
 *
 * Operadores: NOT, AND (&), OR, XOR, = <> < <= > >=, + - * /, parênteses. Comentários (* *) e //.
 */
import type { CompareOp } from '@quadrolab/core';
import { scaleExpr } from './ladder';
import {
  AddressChecker,
  PlcCompileError,
  checkInstanceUniqueness,
  type BoolExpr,
  type CompileIssue,
  type CompiledProgram,
  type CounterKind,
  type NumExpr,
  type PlcAddressSpace,
  type Stmt,
  type TimerKind,
} from './ir';

type TokType = 'id' | 'num' | 'time' | 'op' | 'eof';
interface Tok {
  t: TokType;
  v: string;
  line: number;
  n?: number;
}

const KEYWORDS = new Set([
  'IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'AND', 'OR', 'XOR', 'NOT', 'TRUE', 'FALSE', 'VAR', 'END_VAR', 'TON', 'TOF', 'MOD',
  'TP', 'CTU', 'CTD', 'CTUD', 'R_TRIG', 'F_TRIG', 'PID',
]);

const FUNCTIONS = new Set(['MIN', 'MAX', 'LIMIT', 'ABS', 'SCALE']);
const TIMER_TYPES: Record<string, TimerKind> = { TON: 'ton', TOF: 'tof', TP: 'tp' };
const COUNTER_TYPES: Record<string, CounterKind> = { CTU: 'ctu', CTD: 'ctd', CTUD: 'ctud' };

class StSyntaxError extends Error {
  constructor(
    message: string,
    public readonly line: number,
  ) {
    super(message);
  }
}

function parseTime(lit: string, line: number): number {
  // T#1h2m3s450ms, T#1.5s, TIME#200ms
  const body = lit.replace(/^(T|TIME)#/i, '').replace(/_/g, '');
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let total = 0;
  let consumed = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    consumed += m[0].length;
    const v = Number(m[1]);
    const unit = m[2]!.toLowerCase();
    total += unit === 'h' ? v * 3_600_000 : unit === 'm' ? v * 60_000 : unit === 's' ? v * 1000 : v;
  }
  if (!consumed || consumed !== body.length) throw new StSyntaxError(`literal de tempo inválido "${lit}"`, line);
  return Math.round(total);
}

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let line = 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (src.startsWith('(*', i)) {
      const end = src.indexOf('*)', i + 2);
      if (end < 0) throw new StSyntaxError('comentário (* sem fechamento *)', line);
      line += (src.slice(i, end).match(/\n/g) ?? []).length;
      i = end + 2;
      continue;
    }
    if (src.startsWith('//', i)) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    const time = /^(?:T|TIME)#[0-9_.a-zA-Z]+/i.exec(src.slice(i));
    if (time) {
      toks.push({ t: 'time', v: time[0], line, n: parseTime(time[0], line) });
      i += time[0].length;
      continue;
    }
    const num = /^\d+(?:\.\d+)?/.exec(src.slice(i));
    if (num) {
      toks.push({ t: 'num', v: num[0], line, n: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      toks.push({ t: 'id', v: id[0].toUpperCase(), line });
      i += id[0].length;
      continue;
    }
    const op = /^(:=|=>|<>|<=|>=|[=<>+\-*/();,.:&])/.exec(src.slice(i));
    if (op) {
      toks.push({ t: 'op', v: op[0], line });
      i += op[0].length;
      continue;
    }
    throw new StSyntaxError(`caractere inesperado "${c}"`, line);
  }
  toks.push({ t: 'eof', v: '<fim>', line });
  return toks;
}

type Typed = { type: 'bool'; e: BoolExpr } | { type: 'num'; e: NumExpr };

class Parser {
  private p = 0;
  readonly issues: CompileIssue[] = [];
  private readonly timerKinds = new Map<string, TimerKind>();
  private readonly counterKinds = new Map<string, CounterKind>();
  /** Instâncias locais de R_TRIG/F_TRIG declaradas em VAR. */
  private readonly trigs = new Map<string, 'rise' | 'fall'>();
  private readonly pidsDeclared = new Set<string>();
  readonly timerLines = new Map<string, number>();

  constructor(
    private readonly toks: Tok[],
    private readonly check: AddressChecker,
  ) {}

  private peek(o = 0) {
    return this.toks[this.p + o]!;
  }
  private next() {
    return this.toks[this.p++]!;
  }
  private is(v: string, o = 0) {
    const t = this.peek(o);
    return (t.t === 'op' || t.t === 'id') && t.v === v;
  }
  private accept(v: string) {
    if (this.is(v)) {
      this.p++;
      return true;
    }
    return false;
  }
  private expect(v: string, what = `"${v}"`) {
    const t = this.peek();
    if (!this.is(v)) throw new StSyntaxError(`esperado ${what}, encontrado "${t.v}"`, t.line);
    return this.next();
  }
  private semantic(message: string, line: number) {
    this.issues.push({ message, line });
  }

  program(): Stmt[] {
    if (this.accept('VAR')) this.varBlock();
    const out = this.block(['<eof>']);
    if (this.peek().t !== 'eof') throw new StSyntaxError(`"${this.peek().v}" inesperado`, this.peek().line);
    return out;
  }

  private varBlock() {
    while (!this.accept('END_VAR')) {
      const name = this.next();
      if (name.t === 'eof') throw new StSyntaxError('VAR sem END_VAR', name.line);
      if (name.t !== 'id') throw new StSyntaxError(`nome de variável esperado, encontrado "${name.v}"`, name.line);
      this.expect(':');
      const type = this.next();
      const t = type.v;
      if (TIMER_TYPES[t]) {
        if (!this.check.isTimer(name.v)) this.semantic(`"${name.v}" não é um temporizador deste CLP`, name.line);
        else this.timerKinds.set(name.v, TIMER_TYPES[t]!);
      } else if (COUNTER_TYPES[t]) {
        if (!this.check.isCounter(name.v)) this.semantic(`"${name.v}" não é um contador deste CLP`, name.line);
        else this.counterKinds.set(name.v, COUNTER_TYPES[t]!);
      } else if (t === 'R_TRIG' || t === 'F_TRIG') {
        if (this.check.isBit(name.v) || this.check.numeric(name.v) || this.check.isPid(name.v) || KEYWORDS.has(name.v) || FUNCTIONS.has(name.v)) {
          this.semantic(`"${name.v}" é um endereço ou palavra reservada; escolha outro nome para o ${t}`, name.line);
        } else this.trigs.set(name.v, t === 'R_TRIG' ? 'rise' : 'fall');
      } else if (t === 'PID') {
        if (!this.check.isPid(name.v)) this.semantic(`"${name.v}" não é uma malha PID deste CLP`, name.line);
        else this.pidsDeclared.add(name.v);
      } else {
        this.semantic(`tipo "${t}" não suportado em VAR (use TON, TOF, TP, CTU, CTD, CTUD, R_TRIG, F_TRIG ou PID)`, type.line);
      }
      this.expect(';');
    }
  }

  private block(terminators: string[]): Stmt[] {
    const out: Stmt[] = [];
    while (!(this.peek().t === 'eof' || terminators.some((t) => this.is(t)))) {
      const s = this.statement();
      if (s) out.push(s);
    }
    return out;
  }

  private statement(): Stmt | undefined {
    const t = this.peek();
    if (this.accept(';')) return undefined;
    if (this.accept('IF')) return this.ifStmt();
    if (t.t !== 'id' || KEYWORDS.has(t.v)) throw new StSyntaxError(`instrução inesperada "${t.v}"`, t.line);
    this.next();
    if (this.is('(')) return this.fbCall(t);
    this.expect(':=', '":=" ou "("');
    const value = this.expr();
    this.expect(';');
    if (this.check.isAnalogOut(t.v)) {
      if (value.type !== 'num') this.semantic(`"${t.v}" é saída analógica; expressão booleana não pode ser atribuída`, t.line);
      return { k: 'assignAq', addr: t.v, e: this.asNum(value, t.line) };
    }
    if (this.check.isWord(t.v)) {
      if (value.type !== 'num') this.semantic(`"${t.v}" é word (INT); expressão booleana não pode ser atribuída`, t.line);
      return { k: 'assignNum', addr: t.v, e: this.asNum(value, t.line) };
    }
    if (this.check.isReal(t.v)) {
      if (value.type !== 'num') this.semantic(`"${t.v}" é REAL; expressão booleana não pode ser atribuída`, t.line);
      return { k: 'assignReal', addr: t.v, e: this.asNum(value, t.line) };
    }
    if (!this.check.isWritable(t.v)) this.semantic(`"${t.v}" não pode ser escrito (use Q, M, MW, MD ou AQ)`, t.line);
    if (value.type !== 'bool') this.semantic(`"${t.v}" é bit; expressão numérica não pode ser atribuída`, t.line);
    return { k: 'assign', addr: t.v, e: this.asBool(value, t.line) };
  }

  /** Lê a lista de parâmetros "(A := expr, B => destino, ...)" de uma chamada de bloco. */
  private args(name: Tok, allowed: string[]): Map<string, { v: Typed; line: number; out?: Tok; time?: boolean }> {
    const got = new Map<string, { v: Typed; line: number; out?: Tok; time?: boolean }>();
    this.expect('(');
    do {
      const arg = this.next();
      if (!allowed.includes(arg.v)) throw new StSyntaxError(`parâmetro "${arg.v}" desconhecido em ${name.v} (use ${allowed.join(', ')})`, arg.line);
      if (got.has(arg.v)) this.semantic(`${name.v}: parâmetro ${arg.v} repetido`, arg.line);
      if (this.accept('=>')) {
        const dst = this.next();
        got.set(arg.v, { v: { type: 'num', e: { k: 'num', v: 0 } }, line: arg.line, out: dst });
        continue;
      }
      this.expect(':=', '":=" ou "=>"');
      const time = this.peek().t === 'time' && (this.is(',', 1) || this.is(')', 1));
      got.set(arg.v, { v: this.expr(), line: arg.line, time });
    } while (this.accept(','));
    this.expect(')');
    this.expect(';');
    return got;
  }

  private fbCall(name: Tok): Stmt {
    const id = name.v;
    if (this.check.isTimer(id)) return this.timerCall(name);
    if (this.check.isCounter(id)) return this.counterCall(name);
    if (this.trigs.has(id)) {
      const a = this.args(name, ['CLK']);
      const clk = a.get('CLK');
      if (!clk) this.semantic(`${id}: falta CLK`, name.line);
      this.timerLines.set(id, name.line);
      return { k: 'trig', id, dir: this.trigs.get(id)!, clk: clk ? this.asBool(clk.v, clk.line) : { k: 'lit', v: false } };
    }
    if (this.check.isPid(id)) return this.pidCall(name);
    throw new StSyntaxError(`"${id}" não é um bloco chamável (temporizador, contador, PID ou R_TRIG/F_TRIG declarado em VAR)`, name.line);
  }

  private timerCall(name: Tok): Stmt {
    const a = this.args(name, ['IN', 'PT']);
    const input = a.get('IN');
    const pt = a.get('PT');
    if (!input) this.semantic(`${name.v}: falta IN`, name.line);
    if (!pt) this.semantic(`${name.v}: falta PT`, name.line);
    this.timerLines.set(name.v, name.line);
    return {
      k: 'timer',
      kind: this.timerKinds.get(name.v) ?? 'ton',
      addr: name.v,
      in: input ? this.asBool(input.v, input.line) : { k: 'lit', v: false },
      pt: pt ? this.asNum(pt.v, pt.line) : { k: 'num', v: 0 },
    };
  }

  private counterCall(name: Tok): Stmt {
    const kind = this.counterKinds.get(name.v) ?? 'ctu';
    const params = { ctu: ['CU', 'R', 'PV'], ctd: ['CD', 'LD', 'PV'], ctud: ['CU', 'CD', 'R', 'LD', 'PV'] }[kind];
    const a = this.args(name, params);
    const bit = (p: string): BoolExpr => {
      const x = a.get(p);
      return x ? this.asBool(x.v, x.line) : { k: 'lit', v: false };
    };
    const pv = a.get('PV');
    if (!pv) this.semantic(`${name.v}: falta PV`, name.line);
    if (kind !== 'ctd' && !a.has('CU')) this.semantic(`${name.v}: falta CU`, name.line);
    if (kind === 'ctd' && !a.has('CD')) this.semantic(`${name.v}: falta CD`, name.line);
    this.timerLines.set(name.v, name.line);
    return { k: 'counter', kind, addr: name.v, cu: bit('CU'), cd: bit('CD'), r: bit('R'), ld: bit('LD'), pv: pv ? this.asNum(pv.v, pv.line) : { k: 'num', v: 0 } };
  }

  private pidCall(name: Tok): Stmt {
    const a = this.args(name, ['EN', 'SP', 'PV', 'KP', 'TI', 'TD', 'CYCLE', 'OUT_MIN', 'OUT_MAX', 'MAN', 'MAN_VAL', 'INVERT', 'OUT']);
    const id = name.v;
    const num = (p: string, def?: number): NumExpr => {
      const x = a.get(p);
      if (!x) {
        if (def === undefined) this.semantic(`${id}: falta ${p}`, name.line);
        return { k: 'num', v: def ?? 0 };
      }
      if (x.out) this.semantic(`${id}: ${p} é entrada; use ":="`, x.line);
      const e = this.asNum(x.v, x.line);
      // TI/TD em segundos: literal de tempo (ms) é convertido
      return x.time && (p === 'TI' || p === 'TD') && e.k === 'num' ? { k: 'num', v: e.v / 1000 } : e;
    };
    const konst = (p: string, def?: number): number => {
      const e = num(p, def);
      const v = foldConst(e);
      if (v === undefined) {
        this.semantic(`${id}: ${p} deve ser constante`, a.get(p)!.line);
        return 0;
      }
      return v;
    };
    const flag = (p: string): BoolExpr => {
      const x = a.get(p);
      return x ? this.asBool(x.v, x.line) : { k: 'lit', v: false };
    };
    const outArg = a.get('OUT');
    let out: { k: 'word' | 'real' | 'aq'; addr: string } = { k: 'word', addr: '?' };
    if (!outArg?.out) this.semantic(`${id}: informe a saída com OUT => AQx, MDx ou MWx`, name.line);
    else {
      const t = this.check.numTarget(outArg.out.v);
      if (!t) this.semantic(`${id}: OUT deve ser AQx, MDx ou MWx, recebeu "${outArg.out.v}"`, outArg.line);
      else out = t;
    }
    const inv = a.get('INVERT');
    const invert = inv ? this.asBool(inv.v, inv.line) : { k: 'lit' as const, v: false };
    if (invert.k !== 'lit') this.semantic(`${id}: INVERT deve ser TRUE ou FALSE`, inv!.line);
    const outMin = konst('OUT_MIN');
    const outMax = konst('OUT_MAX');
    if (outMin >= outMax) this.semantic(`${id}: OUT_MIN deve ser menor que OUT_MAX`, name.line);
    const sampleMs = konst('CYCLE', 0);
    if (sampleMs < 0) this.semantic(`${id}: CYCLE não pode ser negativo`, name.line);
    this.timerLines.set(id, name.line);
    return {
      k: 'pid',
      addr: id,
      en: a.has('EN') ? flag('EN') : { k: 'lit', v: true },
      sp: num('SP'),
      pv: num('PV'),
      out,
      kp: num('KP'),
      ti: num('TI', 0),
      td: num('TD', 0),
      sampleMs,
      outMin,
      outMax,
      manual: flag('MAN'),
      manualValue: num('MAN_VAL', outMin),
      invert: invert.k === 'lit' && invert.v,
    };
  }

  private member(t: Tok, member: Tok): Typed {
    const m = member.v;
    if (this.check.isTimer(t.v)) {
      if (m === 'Q') return { type: 'bool', e: { k: 'bit', addr: t.v } };
      if (m === 'ET') return { type: 'num', e: { k: 'et', addr: t.v } };
      throw new StSyntaxError(`membro "${m}" desconhecido em temporizador (use .Q ou .ET)`, member.line);
    }
    if (this.check.isCounter(t.v)) {
      if (m === 'Q' || m === 'QU') return { type: 'bool', e: { k: 'bit', addr: t.v } };
      if (m === 'QD') return { type: 'bool', e: { k: 'ctrQd', addr: t.v } };
      if (m === 'CV') return { type: 'num', e: { k: 'cv', addr: t.v } };
      throw new StSyntaxError(`membro "${m}" desconhecido em contador (use .Q, .QU, .QD ou .CV)`, member.line);
    }
    if (this.trigs.has(t.v)) {
      if (m === 'Q') return { type: 'bool', e: { k: 'trigQ', id: t.v } };
      throw new StSyntaxError(`membro "${m}" desconhecido em ${t.v} (use .Q)`, member.line);
    }
    if (this.check.isPid(t.v)) {
      if (m === 'OUT') return { type: 'num', e: { k: 'pidOut', addr: t.v } };
      throw new StSyntaxError(`membro "${m}" desconhecido em PID (use .OUT)`, member.line);
    }
    this.semantic(`"${t.v}" não é temporizador, contador, PID nem R_TRIG/F_TRIG para usar .${m}`, t.line);
    return { type: 'bool', e: { k: 'lit', v: false } };
  }

  private funcCall(t: Tok): Typed {
    this.expect('(');
    const args: NumExpr[] = [];
    if (!this.is(')')) {
      do args.push(this.asNum(this.expr(), t.line));
      while (this.accept(','));
    }
    this.expect(')');
    const arity: Record<string, number> = { MIN: 2, MAX: 2, LIMIT: 3, ABS: 1, SCALE: 5 };
    if (args.length !== arity[t.v]) {
      this.semantic(`${t.v} espera ${arity[t.v]} argumento(s), recebeu ${args.length}`, t.line);
      return { type: 'num', e: { k: 'num', v: 0 } };
    }
    if (t.v === 'SCALE') {
      const k = args.slice(1).map(foldConst);
      if (k.some((x) => x === undefined)) {
        this.semantic('SCALE: inMin, inMax, outMin e outMax devem ser constantes', t.line);
        return { type: 'num', e: { k: 'num', v: 0 } };
      }
      const [inMin, inMax, outMin, outMax] = k as number[];
      if (inMin === inMax) this.semantic('SCALE: inMin e inMax iguais', t.line);
      return { type: 'num', e: scaleExpr(args[0]!, inMin!, inMax!, outMin!, outMax!, false) };
    }
    const fn = t.v.toLowerCase() as 'min' | 'max' | 'limit' | 'abs';
    return { type: 'num', e: { k: 'fn', fn, args } };
  }

  private ifStmt(): Stmt {
    const branches: { cond: BoolExpr; body: Stmt[] }[] = [];
    let line = this.peek().line;
    let cond = this.asBool(this.expr(), line);
    this.expect('THEN');
    branches.push({ cond, body: this.block(['ELSIF', 'ELSE', 'END_IF']) });
    while (this.accept('ELSIF')) {
      line = this.peek().line;
      cond = this.asBool(this.expr(), line);
      this.expect('THEN');
      branches.push({ cond, body: this.block(['ELSIF', 'ELSE', 'END_IF']) });
    }
    const otherwise = this.accept('ELSE') ? this.block(['END_IF']) : [];
    this.expect('END_IF');
    this.accept(';');
    return { k: 'if', branches, otherwise };
  }

  private asBool(x: Typed, line: number): BoolExpr {
    if (x.type === 'bool') return x.e;
    this.semantic('esperada expressão booleana, encontrada numérica', line);
    return { k: 'lit', v: false };
  }
  private asNum(x: Typed, line: number): NumExpr {
    if (x.type === 'num') return x.e;
    this.semantic('esperada expressão numérica, encontrada booleana', line);
    return { k: 'num', v: 0 };
  }

  // precedência: OR < XOR < AND < comparação < +- < */ < unário
  private expr(): Typed {
    let left = this.xorExpr();
    while (this.is('OR')) {
      const line = this.next().line;
      const right = this.xorExpr();
      left = { type: 'bool', e: { k: 'or', es: [this.asBool(left, line), this.asBool(right, line)] } };
    }
    return left;
  }
  private xorExpr(): Typed {
    let left = this.andExpr();
    while (this.is('XOR')) {
      const line = this.next().line;
      const right = this.andExpr();
      left = { type: 'bool', e: { k: 'xor', a: this.asBool(left, line), b: this.asBool(right, line) } };
    }
    return left;
  }
  private andExpr(): Typed {
    let left = this.cmpExpr();
    while (this.is('AND') || this.is('&')) {
      const line = this.next().line;
      const right = this.cmpExpr();
      left = { type: 'bool', e: { k: 'and', es: [this.asBool(left, line), this.asBool(right, line)] } };
    }
    return left;
  }
  private cmpExpr(): Typed {
    const left = this.sumExpr();
    const ops: Record<string, CompareOp> = { '=': '==', '<>': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
    const t = this.peek();
    if (t.t === 'op' && ops[t.v]) {
      this.next();
      const right = this.sumExpr();
      if (left.type === 'bool' && right.type === 'bool' && (t.v === '=' || t.v === '<>')) {
        const eq: BoolExpr = { k: 'not', e: { k: 'xor', a: left.e, b: right.e } };
        return { type: 'bool', e: t.v === '=' ? eq : { k: 'xor', a: left.e, b: right.e } };
      }
      return { type: 'bool', e: { k: 'cmp', op: ops[t.v]!, a: this.asNum(left, t.line), b: this.asNum(right, t.line) } };
    }
    return left;
  }
  private sumExpr(): Typed {
    let left = this.termExpr();
    while (this.is('+') || this.is('-')) {
      const t = this.next();
      const right = this.termExpr();
      left = { type: 'num', e: { k: 'bin', op: t.v as '+' | '-', a: this.asNum(left, t.line), b: this.asNum(right, t.line) } };
    }
    return left;
  }
  private termExpr(): Typed {
    let left = this.unary();
    while (this.is('*') || this.is('/')) {
      const t = this.next();
      const right = this.unary();
      left = { type: 'num', e: { k: 'bin', op: t.v as '*' | '/', a: this.asNum(left, t.line), b: this.asNum(right, t.line) } };
    }
    return left;
  }
  private unary(): Typed {
    const t = this.peek();
    if (this.accept('NOT')) return { type: 'bool', e: { k: 'not', e: this.asBool(this.unary(), t.line) } };
    if (this.accept('-')) return { type: 'num', e: { k: 'neg', e: this.asNum(this.unary(), t.line) } };
    return this.primary();
  }
  private primary(): Typed {
    const t = this.next();
    if (t.t === 'num' || t.t === 'time') return { type: 'num', e: { k: 'num', v: t.n! } };
    if (t.v === '(' && t.t === 'op') {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.t === 'id') {
      if (t.v === 'TRUE' || t.v === 'FALSE') return { type: 'bool', e: { k: 'lit', v: t.v === 'TRUE' } };
      if (t.v === 'VALID') {
        this.expect('(');
        const a = this.next();
        this.expect(')');
        if (!this.check.isAnalog(a.v)) this.semantic(`VALID exige entrada analógica, recebeu "${a.v}"`, a.line);
        return { type: 'bool', e: { k: 'valid', addr: a.v } };
      }
      if (KEYWORDS.has(t.v)) throw new StSyntaxError(`"${t.v}" inesperado em expressão`, t.line);
      if (FUNCTIONS.has(t.v) && this.is('(')) return this.funcCall(t);
      if (this.accept('.')) return this.member(t, this.next());
      if (this.check.isAnalog(t.v)) return { type: 'num', e: { k: 'ana', addr: t.v } };
      if (this.check.isWord(t.v)) return { type: 'num', e: { k: 'word', addr: t.v } };
      if (this.check.isReal(t.v)) return { type: 'num', e: { k: 'real', addr: t.v } };
      if (this.check.isAnalogOut(t.v)) return { type: 'num', e: { k: 'aq', addr: t.v } };
      if (!this.check.isBit(t.v)) this.semantic(`"${t.v}" não existe neste CLP (${this.check.describe()})`, t.line);
      return { type: 'bool', e: { k: 'bit', addr: t.v } };
    }
    throw new StSyntaxError(`"${t.v}" inesperado em expressão`, t.line);
  }
}

function foldConst(e: NumExpr): number | undefined {
  if (e.k === 'num') return e.v;
  if (e.k === 'neg') {
    const v = foldConst(e.e);
    return v === undefined ? undefined : -v;
  }
  if (e.k === 'bin') {
    const a = foldConst(e.a);
    const b = foldConst(e.b);
    if (a === undefined || b === undefined) return undefined;
    return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : b === 0 ? undefined : a / b;
  }
  return undefined;
}

export function compileSt(source: string, space: PlcAddressSpace): CompiledProgram {
  let statements: Stmt[];
  let parser: Parser;
  try {
    parser = new Parser(tokenize(source), new AddressChecker(space));
    statements = parser.program();
  } catch (e) {
    if (e instanceof StSyntaxError) throw new PlcCompileError([{ line: e.line, message: e.message }]);
    throw e;
  }
  const issues = [...parser.issues];
  checkInstanceUniqueness(statements, issues, (addr) => ({ line: parser.timerLines.get(addr), message: '' }));
  if (issues.length) throw new PlcCompileError(issues);
  return { language: 'st', statements };
}
