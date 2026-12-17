import { describe, expect, it } from 'vitest';
import type { LadderRung } from '@quadrolab/core';
import { PlcCompileError, PlcRuntime, compileLadder, compileSt, type PlcAddressSpace } from '../src';

const space: PlcAddressSpace = {
  inputs: ['I0', 'I1', 'I2', 'I3'],
  outputs: ['Q0', 'Q1', 'Q2', 'Q3'],
  analog: ['AI0', 'AI1'],
  memory: Array.from({ length: 8 }, (_, i) => `M${i}`),
  timers: ['T0', 'T1', 'T2', 'T3'],
  words: Array.from({ length: 16 }, (_, i) => `MW${i}`),
};

/** roda n scans de 10 ms com as entradas dadas */
function run(rt: PlcRuntime, n: number, inputs: Record<string, boolean> = {}, analog: Record<string, number | null> = {}) {
  let out: Record<string, boolean> = {};
  for (let i = 0; i < n; i++) out = rt.scan(10, inputs, analog);
  return out;
}

const selo: LadderRung[] = [
  {
    comment: 'Q0 = (I1 + Q0) · I0',
    branches: [
      [{ kind: 'no', address: 'I0' }, { kind: 'no', address: 'I1' }],
      [{ kind: 'no', address: 'I0' }, { kind: 'no', address: 'Q0' }],
    ],
    output: { kind: 'coil', address: 'Q0' },
  },
];

describe('Ladder', () => {
  it('selo: liga, mantém, desliga', () => {
    const rt = new PlcRuntime(space, compileLadder(selo, space));
    expect(run(rt, 1, { I0: true }).Q0).toBe(false);
    expect(run(rt, 1, { I0: true, I1: true }).Q0).toBe(true);
    expect(run(rt, 1, { I0: true }).Q0).toBe(true);
    expect(run(rt, 1, {}).Q0).toBe(false);
  });

  it('SET/RESET e comparação analógica', () => {
    const rungs: LadderRung[] = [
      { branches: [[{ kind: 'compare', address: 'AI0', op: '>=', value: 7 }]], output: { kind: 'set', address: 'M0' } },
      { branches: [[{ kind: 'no', address: 'I3' }]], output: { kind: 'reset', address: 'M0' } },
      { branches: [[{ kind: 'no', address: 'M0' }]], output: { kind: 'coil', address: 'Q1' } },
    ];
    const rt = new PlcRuntime(space, compileLadder(rungs, space));
    expect(run(rt, 1, {}, { AI0: 6.9 }).Q1).toBe(false);
    expect(run(rt, 1, {}, { AI0: 7 }).Q1).toBe(true);
    expect(run(rt, 1, {}, { AI0: 2 }).Q1).toBe(true); // retido
    expect(run(rt, 1, { I3: true }, { AI0: 2 }).Q1).toBe(false);
    expect(run(rt, 1, {}, { AI0: null }).Q1).toBe(false); // sinal ausente
  });

  it('erros de compilação apontam a rede', () => {
    const bad: LadderRung[] = [
      { branches: [[{ kind: 'no', address: 'I9' }]], output: { kind: 'coil', address: 'I0' } },
      { branches: [[{ kind: 'compare', address: 'I1', op: '>', value: 1 }]], output: { kind: 'ton', address: 'T0' } },
    ];
    try {
      compileLadder(bad, space);
      expect.fail('deveria falhar');
    } catch (e) {
      const issues = (e as PlcCompileError).issues;
      expect(issues.map((i) => i.rung)).toEqual([0, 0, 1, 1]);
      expect(issues[0]!.message).toMatch(/I9/);
    }
  });
});

describe('Temporizadores', () => {
  it('TON 100 ms com scan de 10 ms', () => {
    const rt = new PlcRuntime(space, compileLadder([
      { branches: [[{ kind: 'no', address: 'I0' }]], output: { kind: 'ton', address: 'T0', presetMs: 100 } },
      { branches: [[{ kind: 'no', address: 'T0' }]], output: { kind: 'coil', address: 'Q0' } },
    ], space));
    expect(run(rt, 10, { I0: true }).Q0).toBe(false); // elapsed 90
    expect(run(rt, 1, { I0: true }).Q0).toBe(true); // elapsed 100
    expect(rt.snapshot().timers.T0!.elapsedMs).toBe(100);
    expect(run(rt, 1, {}).Q0).toBe(false); // reseta ao cair IN
    expect(rt.snapshot().timers.T0!.elapsedMs).toBe(0);
  });

  it('TOF 50 ms mantém a saída após IN cair', () => {
    const rt = new PlcRuntime(space, compileSt('VAR T1 : TOF; END_VAR\nT1(IN := I0, PT := T#50ms);\nQ0 := T1.Q;', space));
    expect(run(rt, 1, {}).Q0).toBe(false);
    expect(run(rt, 1, { I0: true }).Q0).toBe(true);
    expect(run(rt, 4, {}).Q0).toBe(true); // 0,10,20,30
    expect(run(rt, 1, {}).Q0).toBe(true); // 40
    expect(run(rt, 1, {}).Q0).toBe(false); // 50
  });
});

describe('Structured Text', () => {
  it('equivale ao Ladder de selo', () => {
    const rt = new PlcRuntime(space, compileSt('(* partida com selo *)\nQ0 := (I1 OR Q0) AND I0;', space));
    expect(run(rt, 1, { I0: true, I1: true }).Q0).toBe(true);
    expect(run(rt, 1, { I0: true }).Q0).toBe(true);
    expect(run(rt, 1, {}).Q0).toBe(false);
  });

  it('IF/ELSIF/ELSE, aritmética, VALID e T.ET', () => {
    const src = `
      // escala 4-20 mA → 0-100 %
      IF NOT VALID(AI1) THEN
        Q3 := TRUE;           (* falha de sinal *)
        Q2 := FALSE;
      ELSIF (AI1 - 4) * 100 / 16 > 75 THEN
        Q2 := TRUE; Q3 := FALSE;
      ELSE
        Q2 := FALSE; Q3 := FALSE;
      END_IF;
      T0(IN := I0, PT := T#1s);
      M0 := T0.ET >= 500;
    `;
    const rt = new PlcRuntime(space, compileSt(src, space));
    expect(run(rt, 1, {}, { AI1: null })).toMatchObject({ Q2: false, Q3: true });
    expect(run(rt, 1, {}, { AI1: 16 })).toMatchObject({ Q2: false, Q3: false }); // (16-4)*100/16 = 75, não > 75
    expect(run(rt, 1, {}, { AI1: 16.1 })).toMatchObject({ Q2: true, Q3: false });
    run(rt, 1, { I0: true });
    run(rt, 50, { I0: true });
    expect(rt.snapshot().bits.M0).toBe(true);
  });

  it('erros com número da linha', () => {
    const err = (src: string) => {
      try {
        compileSt(src, space);
      } catch (e) {
        return (e as PlcCompileError).issues;
      }
      throw new Error('não falhou');
    };
    expect(err('Q0 := I0 AND\n;')[0]).toMatchObject({ line: 2 });
    expect(err('Q0 := I0;\nI1 := TRUE;')[0]).toMatchObject({ line: 2, message: expect.stringMatching(/não pode ser escrito/) });
    expect(err('Q0 := AI0;')[0]!.message).toMatch(/numérica/);
    expect(err('Q0 := X9;')[0]!.message).toMatch(/X9/);
    expect(err('IF I0 THEN Q0 := TRUE;')[0]!.message).toMatch(/END_IF/);
    expect(err('T0(IN := I0, PT := T#1s);\nT0(IN := I1, PT := T#1s);')[0]!.message).toMatch(/mais de um lugar/);
  });
});

describe('words MW (INT16)', () => {
  it('ST: escala, arredonda, satura e compara com setpoint', () => {
    const rt = new PlcRuntime(space, compileSt(`
      MW0 := (AI1 - 4.0) * 1000 / 16;     // 4-20 mA → 0..1000 (‰)
      MW2 := AI0 * 10000;                 // satura em 32767
      Q0 := MW0 > MW1;                    // MW1 = setpoint vindo de fora
    `, space));
    rt.writeExternal('MW1', 500);
    run(rt, 1, {}, { AI0: 9, AI1: 12 });
    expect(rt.snapshot().words).toMatchObject({ MW0: 500, MW1: 500, MW2: 32767 });
    expect(rt.outputs().Q0).toBe(false);
    run(rt, 1, {}, { AI0: 9, AI1: 12.1 });
    expect(rt.snapshot().words.MW0).toBe(506); // 506,25 arredondado
    expect(rt.outputs().Q0).toBe(true);
    run(rt, 1, {}, { AI0: 9, AI1: null }); // sinal inválido: mantém o último valor
    expect(rt.snapshot().words.MW0).toBe(506);
  });

  it('Ladder: MOVE e comparação entre valores', () => {
    const rt = new PlcRuntime(space, compileLadder([
      { branches: [[{ kind: 'no', address: 'I0' }]], output: { kind: 'move', address: 'MW3', value: 1234 } },
      { branches: [[{ kind: 'no', address: 'I1' }]], output: { kind: 'move', address: 'MW4', source: 'MW3' } },
      { branches: [[{ kind: 'compare', address: 'MW4', op: '==', value: 0, against: 'MW3' }]], output: { kind: 'coil', address: 'Q2' } },
    ], space));
    run(rt, 1, { I0: true });
    expect(rt.snapshot().words.MW3).toBe(1234);
    expect(rt.outputs().Q2).toBe(false);
    run(rt, 1, { I1: true });
    expect(rt.snapshot().words.MW4).toBe(1234);
    expect(rt.outputs().Q2).toBe(true);
  });

  it('erros: tipo errado, destino inválido, escrita externa proibida', () => {
    expect(() => compileSt('MW0 := I0;', space)).toThrow(/word/);
    expect(() => compileSt('Q0 := MW0;', space)).toThrow(/numérica/);
    expect(() => compileLadder([{ branches: [[{ kind: 'no', address: 'I0' }]], output: { kind: 'move', address: 'Q0', value: 1 } }], space)).toThrow(/MWx/);
    const rt = new PlcRuntime(space, compileSt('', space));
    expect(() => rt.writeExternal('Q0', true)).toThrow(/somente M e MW/);
    expect(() => rt.writeExternal('M0', 3)).toThrow(/bit/);
    rt.writeExternal('MW5', -40000);
    expect(rt.snapshot().words.MW5).toBe(-32768);
  });
});
