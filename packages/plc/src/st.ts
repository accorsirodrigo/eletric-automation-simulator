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
 *
 * Operadores: NOT, AND (&), OR, XOR, = <> < <= > >=, + - * /, parênteses. Comentários (* *) e //.
 */
import type { CompareOp } from '@quadrolab/core';
import {
  AddressChecker,
  PlcCompileError,
  checkTimerUniqueness,
  type BoolExpr,
  type CompileIssue,
  type CompiledProgram,
  type NumExpr,
  type PlcAddressSpace,
  type Stmt,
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
]);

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
    const op = /^(:=|<>|<=|>=|[=<>+\-*/();,.:&])/.exec(src.slice(i));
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
  private readonly timerKinds = new Map<string, 'ton' | 'tof'>();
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
      if (type.v !== 'TON' && type.v !== 'TOF') {
        this.semantic(`tipo "${type.v}" não suportado em VAR (somente TON/TOF para temporizadores)`, type.line);
      } else if (!this.check.isTimer(name.v)) {
        this.semantic(`"${name.v}" não é um temporizador deste CLP`, name.line);
      } else this.timerKinds.set(name.v, type.v === 'TON' ? 'ton' : 'tof');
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
    if (this.is('(')) return this.timerCall(t);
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
    if (!this.check.isWritable(t.v)) this.semantic(`"${t.v}" não pode ser escrito (use Q, M, MW ou AQ)`, t.line);
    if (value.type !== 'bool') this.semantic(`"${t.v}" é bit; expressão numérica não pode ser atribuída`, t.line);
    return { k: 'assign', addr: t.v, e: this.asBool(value, t.line) };
  }

  private timerCall(name: Tok): Stmt {
    this.expect('(');
    let input: BoolExpr | undefined;
    let pt: number | undefined;
    do {
      const arg = this.next();
      this.expect(':=');
      if (arg.v === 'IN') input = this.asBool(this.expr(), arg.line);
      else if (arg.v === 'PT') {
        const v = this.next();
        if (v.t === 'time' || v.t === 'num') pt = v.n;
        else throw new StSyntaxError('PT deve ser um tempo (ex.: T#2s) ou número de ms', v.line);
      } else throw new StSyntaxError(`parâmetro "${arg.v}" desconhecido (use IN e PT)`, arg.line);
    } while (this.accept(','));
    this.expect(')');
    this.expect(';');
    if (!this.check.isTimer(name.v)) this.semantic(`"${name.v}" não é um temporizador deste CLP`, name.line);
    if (!input) this.semantic(`${name.v}: falta IN`, name.line);
    if (pt === undefined) this.semantic(`${name.v}: falta PT`, name.line);
    this.timerLines.set(name.v, name.line);
    return { k: 'timer', kind: this.timerKinds.get(name.v) ?? 'ton', addr: name.v, in: input ?? { k: 'lit', v: false }, presetMs: pt ?? 0 };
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
      if (this.accept('.')) {
        const member = this.next();
        if (!this.check.isTimer(t.v)) this.semantic(`"${t.v}" não é temporizador para usar .${member.v}`, t.line);
        if (member.v === 'Q') return { type: 'bool', e: { k: 'bit', addr: t.v } };
        if (member.v === 'ET') return { type: 'num', e: { k: 'et', addr: t.v } };
        throw new StSyntaxError(`membro "${member.v}" desconhecido (use .Q ou .ET)`, member.line);
      }
      if (this.check.isAnalog(t.v)) return { type: 'num', e: { k: 'ana', addr: t.v } };
      if (this.check.isWord(t.v)) return { type: 'num', e: { k: 'word', addr: t.v } };
      if (this.check.isAnalogOut(t.v)) return { type: 'num', e: { k: 'aq', addr: t.v } };
      if (!this.check.isBit(t.v)) this.semantic(`"${t.v}" não existe neste CLP (${this.check.describe()})`, t.line);
      return { type: 'bool', e: { k: 'bit', addr: t.v } };
    }
    throw new StSyntaxError(`"${t.v}" inesperado em expressão`, t.line);
  }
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
  checkTimerUniqueness(statements, issues, (addr) => ({ line: parser.timerLines.get(addr), message: '' }));
  if (issues.length) throw new PlcCompileError(issues);
  return { language: 'st', statements };
}
