import { describe, expect, it } from 'vitest';
import type { LadderOutput, LadderRung } from '@quadrolab/core';
import { PlcCompileError, PlcRuntime, compileLadder, compileSt, ladderToSt, toReal, type PlcAddressSpace } from '../src';

const space: PlcAddressSpace = {
  inputs: ['I0', 'I1'],
  outputs: ['Q0', 'Q1'],
  analog: ['AI0', 'AI1'],
  memory: ['M0', 'M7'],
  timers: ['T0'],
  words: ['MW0', 'MW1'],
  reals: ['MD0', 'MD1', 'MD2', 'MD3'],
  analogOut: ['AQ0'],
  pids: ['PID0'],
};
const always = (output: LadderOutput): LadderRung => ({ branches: [[{ kind: 'nc', address: 'M7' }]], output });
const issuesOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof PlcCompileError) return e.issues;
    throw e;
  }
  return [];
};

describe('memórias REAL (MD)', () => {
  it('ST: atribuição com casas decimais (float32), sem saturar em INT16, e leitura em expressões', () => {
    const rt = new PlcRuntime(space, compileSt('MD0 := 0.1 + 0.2;\nMD1 := 100000.5;\nMW0 := MD0 * 10;\nQ0 := MD0 > 0.25;\nMD2 := SCALE(AI1, 4, 20, 0, 100);\nAQ0 := MD2 / 10.0;', space));
    const out = rt.scan(10, {}, { AI1: 12 });
    const r = rt.snapshot().reals!;
    expect(r.MD0).toBe(Math.fround(0.3));
    expect(r.MD1).toBe(100000.5);
    expect(r.MD2).toBe(50);
    expect(rt.snapshot().words.MW0).toBe(3);
    expect(rt.snapshot().aout.AQ0).toBe(5);
    expect(out.Q0).toBe(true);
  });

  it('sinal ausente e divisão por zero não escrevem; overflow satura no máximo do REAL', () => {
    const rt = new PlcRuntime(space, compileSt('MD0 := AI0;\nMD1 := 1.0 / MW0;\nMD2 := 1e38 * 10;'.replace('1e38', '100000000000000000000000000000000000000'), space));
    rt.writeExternal('MD0', 7.5);
    rt.writeExternal('MD1', 2);
    rt.scan(10, {}, { AI0: null });
    const r = rt.snapshot().reals!;
    expect(r.MD0).toBe(7.5);
    expect(r.MD1).toBe(2);
    expect(r.MD2).toBe(toReal(1e39));
    expect(Number.isFinite(r.MD2!)).toBe(true);
  });

  it('Ladder: MOVE, matemática, SCALE e PID com MD (operandos e destino)', () => {
    const rungs: LadderRung[] = [
      always({ kind: 'move', address: 'MD0', value: 1.5 }),
      always({ kind: 'mul', address: 'MD1', in1: 'MD0', in2: 0.5 }),
      always({ kind: 'scale', address: 'MD2', in: 'AI1', inMin: 4, inMax: 20, outMin: 0, outMax: 100 }),
      { branches: [[{ kind: 'compare', address: 'MD1', op: '>', value: 0.7 }]], output: { kind: 'coil', address: 'Q1' } },
      always({ kind: 'pid', address: 'PID0', output: 'MD3', sp: 60, pv: 'MD2', kp: 'MD0', ti: 0, td: 0, outMin: 0, outMax: 100 }),
    ];
    const rt = new PlcRuntime(space, compileLadder(rungs, space));
    const out = rt.scan(10, {}, { AI1: 10 }); // 37,5 %
    const r = rt.snapshot().reals!;
    expect(r).toMatchObject({ MD0: 1.5, MD1: 0.75, MD2: 37.5 });
    expect(r.MD3).toBeCloseTo(1.5 * (60 - 37.5)); // P = Kp·e, sem arredondar a inteiro
    expect(out.Q1).toBe(true);
    // Ladder → ST gera a mesma IR
    const st = ladderToSt(rungs);
    const rt2 = new PlcRuntime(space, compileSt(st, space));
    rt2.scan(10, {}, { AI1: 10 });
    expect(rt2.snapshot().reals).toEqual(rt.snapshot().reals);
  });

  it('escrita externa: número finito; tipos errados e MD inexistente são erros de compilação', () => {
    const rt = new PlcRuntime(space, compileSt('', space));
    rt.writeExternal('MD3', 1.1);
    expect(rt.snapshot().reals!.MD3).toBe(Math.fround(1.1));
    expect(() => rt.writeExternal('MD3', Number.NaN)).toThrow(/inválido/);
    expect(() => rt.writeExternal('MD3', true)).toThrow(/REAL/);
    const st = issuesOf(() => compileSt('MD0 := I0;\nMD9 := 1.0;', space)).map((i) => i.message).join('\n');
    expect(st).toMatch(/"MD0" é REAL/);
    expect(st).toMatch(/"MD9" não pode ser escrito/);
    const ld = issuesOf(() => compileLadder([always({ kind: 'move', address: 'MD9', value: 1 })], space));
    expect(ld[0]!.message).toMatch(/REAL MDx/);
  });

  it('CLP sem MD continua igual (snapshot sem reals)', () => {
    const { reals: _ignored, ...noReals } = space;
    const rt = new PlcRuntime(noReals, compileSt('MW0 := 3;', noReals));
    rt.scan(10, {}, {});
    expect(rt.snapshot().reals).toBeUndefined();
    expect(issuesOf(() => compileSt("Q0 := MD0 > 1.0;", noReals))[0]!.message).toMatch(/"MD0" não existe/);
  });
});
