import type { LadderContact, LadderRung } from '@quadrolab/core';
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

/** Compila redes Ladder para IR. Lança PlcCompileError com todos os problemas encontrados. */
export function compileLadder(rungs: LadderRung[], space: PlcAddressSpace): CompiledProgram {
  const check = new AddressChecker(space);
  const issues: CompileIssue[] = [];
  const statements: Stmt[] = [];
  const timerRung = new Map<string, number>();

  const num = (a: string): NumExpr | undefined =>
    check.isAnalog(a) ? { k: 'ana', addr: a } : check.isWord(a) ? { k: 'word', addr: a } : check.isAnalogOut(a) ? { k: 'aq', addr: a } : undefined;

  rungs.forEach((rung, r) => {
    const err = (message: string) => issues.push({ rung: r, message });
    if (!rung.branches.length) err('rede sem contatos');

    const contact = (c: LadderContact): BoolExpr | undefined => {
      if (c.kind === 'compare') {
        const a = num(c.address);
        if (!a) {
          err(`comparação exige valor numérico (AIx ou MWx), recebeu "${c.address}"`);
          return undefined;
        }
        let b: NumExpr | undefined = { k: 'num', v: c.value };
        if (c.against) {
          b = num(c.against);
          if (!b) err(`comparação: "${c.against}" não é AIx nem MWx`);
        } else if (!Number.isFinite(c.value)) err(`valor de comparação inválido em ${c.address}`);
        return b ? { k: 'cmp', op: c.op, a, b } : undefined;
      }
      if (!check.isBit(c.address)) {
        err(`endereço "${c.address}" não existe neste CLP (${check.describe()})`);
        return undefined;
      }
      const bit: BoolExpr = { k: 'bit', addr: c.address };
      return c.kind === 'nc' ? { k: 'not', e: bit } : bit;
    };

    const branches: BoolExpr[] = [];
    rung.branches.forEach((b, i) => {
      if (!b.length) return err(`ramo ${i + 1} vazio`);
      const es = b.map(contact).filter((x): x is BoolExpr => !!x);
      branches.push(es.length === 1 ? es[0]! : { k: 'and', es });
    });
    const cond: BoolExpr = branches.length === 1 ? branches[0]! : { k: 'or', es: branches };

    const o = rung.output;
    if (o.kind === 'move') {
      const toAq = check.isAnalogOut(o.address);
      if (!check.isWord(o.address) && !toAq) err(`MOVE: destino "${o.address}" deve ser uma word MWx ou saída analógica AQx`);
      let src: NumExpr | undefined = { k: 'num', v: o.value ?? 0 };
      if (o.source) {
        src = num(o.source);
        if (!src) err(`MOVE: origem "${o.source}" não é AIx, MWx nem AQx`);
      } else if (o.value === undefined || !Number.isFinite(o.value)) err('MOVE: informe source ou value');
      statements.push({ k: 'if', branches: [{ cond, body: [{ k: toAq ? 'assignAq' : 'assignNum', addr: o.address, e: src ?? { k: 'num', v: 0 } }] }], otherwise: [] });
    } else if (o.kind === 'ton' || o.kind === 'tof') {
      if (!check.isTimer(o.address)) err(`"${o.address}" não é um temporizador`);
      if (o.presetMs === undefined || !Number.isFinite(o.presetMs) || o.presetMs < 0) err(`${o.address}: tempo (presetMs) inválido`);
      timerRung.set(o.address, r);
      statements.push({ k: 'timer', kind: o.kind, addr: o.address, in: cond, presetMs: o.presetMs ?? 0 });
    } else {
      if (!check.isWritable(o.address)) err(`saída "${o.address}" não pode ser escrita (use Q ou M)`);
      statements.push({ k: o.kind === 'coil' ? 'assign' : o.kind, addr: o.address, e: cond });
    }
  });

  checkTimerUniqueness(statements, issues, (addr) => ({ rung: timerRung.get(addr), message: '' }));
  if (issues.length) throw new PlcCompileError(issues);
  return { language: 'ladder', statements };
}
