import { describe, expect, it } from 'vitest';
import type { LadderOutput, LadderRung } from '@quadrolab/core';
import { PlcCompileError, PlcRuntime, compileLadder, compileSt, type PlcAddressSpace } from '../src';

const space: PlcAddressSpace = {
  inputs: ['I0', 'I1', 'I2', 'I3'],
  outputs: ['Q0', 'Q1', 'Q2', 'Q3'],
  analog: ['AI0', 'AI1'],
  memory: Array.from({ length: 8 }, (_, i) => `M${i}`),
  timers: ['T0', 'T1', 'T2', 'T3'],
  words: Array.from({ length: 16 }, (_, i) => `MW${i}`),
  analogOut: ['AQ0', 'AQ1'],
  counters: ['C0', 'C1', 'C2', 'C3'],
  pids: ['PID0', 'PID1'],
};

type In = Record<string, boolean>;
type An = Record<string, number | null>;
const run = (rt: PlcRuntime, n: number, inputs: In = {}, analog: An = {}, dt = 10) => {
  let out: Record<string, boolean> = {};
  for (let i = 0; i < n; i++) out = rt.scan(dt, inputs, analog);
  return out;
};
const rung = (output: LadderOutput, address = 'I0', kind: 'no' | 'nc' | 'p' | 'n' = 'no'): LadderRung => ({ branches: [[{ kind, address }]], output });
const always = (output: LadderOutput): LadderRung => ({ branches: [[{ kind: 'nc', address: 'M7' }]], output });
const ladder = (...rungs: LadderRung[]) => new PlcRuntime(space, compileLadder(rungs, space));
const issuesOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof PlcCompileError) return e.issues;
    throw e;
  }
  return [];
};

describe('TP (pulso)', () => {
  it('pulso de duração fixa na borda; ignora redisparo; ET fica em PT até IN cair', () => {
    const rt = ladder(rung({ kind: 'tp', address: 'T0', presetMs: 50 }), rung({ kind: 'coil', address: 'Q0' }, 'T0'));
    expect(run(rt, 1, { I0: true }).Q0).toBe(true); // borda: liga já
    expect(run(rt, 4, {}).Q0).toBe(true); // IN caiu, pulso continua (ET 40)
    expect(run(rt, 1, { I0: true }).Q0).toBe(false); // ET 50 → fim; nova borda durante o pulso não conta
    expect(rt.snapshot().timers.T0!.elapsedMs).toBe(50);
    expect(run(rt, 3, { I0: true }).Q0).toBe(false); // IN mantido: não redispara
    expect(rt.snapshot().timers.T0!.elapsedMs).toBe(50);
    run(rt, 1, {});
    expect(rt.snapshot().timers.T0!.elapsedMs).toBe(0);
    expect(run(rt, 1, { I0: true }).Q0).toBe(true); // nova borda: novo pulso
  });

  it('PT = 0 não gera pulso', () => {
    const rt = ladder(rung({ kind: 'tp', address: 'T0', presetMs: 0 }));
    run(rt, 1, { I0: true });
    expect(rt.snapshot().bits.T0).toBe(false);
  });

  it('PT vindo de word (MW) e ET em comparação/MOVE', () => {
    const rt = ladder(
      rung({ kind: 'ton', address: 'T1', presetMs: 'MW3' }),
      { branches: [[{ kind: 'compare', address: 'T1.ET', op: '>=', value: 30 }]], output: { kind: 'coil', address: 'Q1' } },
      always({ kind: 'move', address: 'MW4', source: 'T1.ET' }),
    );
    rt.writeExternal('MW3', 60);
    run(rt, 4, { I0: true }); // ET 30
    expect(rt.snapshot().bits.Q1).toBe(true);
    expect(rt.snapshot().words.MW4).toBe(30);
    expect(rt.snapshot().timers.T1!.presetMs).toBe(60);
    run(rt, 3, { I0: true });
    expect(rt.snapshot().bits.T1).toBe(true);
  });
});

describe('Contadores', () => {
  it('CTU conta bordas de subida, Q com CV >= PV, R zera', () => {
    const rt = ladder(rung({ kind: 'ctu', address: 'C0', preset: 3, reset: 'I1' }), rung({ kind: 'coil', address: 'Q0' }, 'C0'));
    for (let i = 0; i < 2; i++) {
      run(rt, 2, { I0: true });
      run(rt, 2, {});
    }
    expect(rt.snapshot().counters!.C0!.cv).toBe(2);
    expect(rt.snapshot().bits.Q0).toBe(false);
    run(rt, 5, { I0: true }); // manter IN não conta de novo
    expect(rt.snapshot().counters!.C0!.cv).toBe(3);
    expect(run(rt, 1, {}).Q0).toBe(true);
    run(rt, 1, { I1: true });
    expect(rt.snapshot().counters!.C0!.cv).toBe(0);
    expect(run(rt, 1, {}).Q0).toBe(false);
  });

  it('CTU: reset tem prioridade e não conta borda simultânea; entrada já em 1 no 1º scan conta (IEC)', () => {
    const rt = ladder(rung({ kind: 'ctu', address: 'C0', preset: 2, reset: 'I1' }));
    run(rt, 1, { I0: true });
    expect(rt.snapshot().counters!.C0!.cv).toBe(1);
    run(rt, 1, {});
    run(rt, 1, { I0: true, I1: true });
    expect(rt.snapshot().counters!.C0!.cv).toBe(0);
  });

  it('CTD: LD carrega PV, conta para baixo, Q com CV <= 0', () => {
    const rt = ladder(rung({ kind: 'ctd', address: 'C1', preset: 2, load: 'I2' }));
    expect(rt.snapshot().bits.C1).toBe(false);
    run(rt, 1, { I2: true });
    expect(rt.snapshot().counters!.C1!.cv).toBe(2);
    for (let i = 0; i < 3; i++) {
      run(rt, 1, { I0: true });
      run(rt, 1, {});
    }
    expect(rt.snapshot().counters!.C1!.cv).toBe(-1);
    expect(rt.snapshot().bits.C1).toBe(true);
  });

  it('CTUD: sobe/desce, QU/QD, CU e CD juntos se anulam; PV por word; CV em comparação', () => {
    const rt = ladder(
      rung({ kind: 'ctud', address: 'C2', preset: 'MW0', down: 'I1', reset: 'I2', load: 'I3' }),
      { branches: [[{ kind: 'compare', address: 'C2.CV', op: '==', value: 2 }]], output: { kind: 'coil', address: 'Q2' } },
    );
    rt.writeExternal('MW0', 2);
    const pulse = (i: In) => {
      run(rt, 1, i);
      run(rt, 1, {});
    };
    pulse({ I0: true });
    pulse({ I0: true });
    expect(rt.snapshot().counters!.C2).toMatchObject({ cv: 2, qu: true, qd: false });
    expect(rt.snapshot().bits.Q2).toBe(true);
    pulse({ I0: true, I1: true });
    expect(rt.snapshot().counters!.C2!.cv).toBe(2);
    pulse({ I1: true });
    pulse({ I1: true });
    expect(rt.snapshot().counters!.C2).toMatchObject({ cv: 0, qu: false, qd: true });
    run(rt, 1, { I3: true });
    expect(rt.snapshot().counters!.C2!.cv).toBe(2);
    run(rt, 1, { I2: true, I3: true }); // R tem prioridade sobre LD
    expect(rt.snapshot().counters!.C2!.cv).toBe(0);
  });

  it('CV satura em INT16; contador sem execução não aparece no snapshot', () => {
    const rt = new PlcRuntime(space, compileSt('IF FALSE THEN C0(CU := I0, PV := 10); END_IF;', space));
    run(rt, 1, { I0: true });
    // CTD carregado perto do limite inferior
    const rt2 = new PlcRuntime(space, compileSt('VAR C1 : CTD; END_VAR C1(CD := I0, LD := I1, PV := -32767);', space));
    run(rt2, 1, { I1: true });
    for (let i = 0; i < 3; i++) {
      run(rt2, 1, { I0: true });
      run(rt2, 1, {});
    }
    expect(rt2.snapshot().counters!.C1!.cv).toBe(-32768);
    expect(rt.snapshot().counters).toEqual({});
  });

  it('erros de compilação de contadores', () => {
    const issues = issuesOf(() =>
      compileLadder(
        [
          rung({ kind: 'ctu', address: 'T0', preset: 1 }),
          rung({ kind: 'ctu', address: 'C0', preset: 'I0', load: 'I1' }),
          rung({ kind: 'ctd', address: 'C0', preset: 1 }),
        ],
        space,
      ),
    );
    expect(issues.map((i) => i.message).join('\n')).toMatch(/não é um contador[\s\S]*não é um valor numérico[\s\S]*CTU não tem entrada LD[\s\S]*C0 usado em mais de um lugar/);
  });
});

describe('Contatos de borda P/N', () => {
  it('P: verdadeiro só no scan da subida; N só na descida', () => {
    const rt = ladder(
      rung({ kind: 'ctu', address: 'C0', preset: 100 }, 'I0', 'p'), // conta scans em que a borda é vista
      rung({ kind: 'coil', address: 'Q1' }, 'I0', 'n'),
      { branches: [[{ kind: 'p', address: 'I1' }]], output: { kind: 'set', address: 'M0' } },
    );
    run(rt, 1, { I0: true });
    expect(rt.snapshot().counters!.C0!.cv).toBe(1);
    run(rt, 3, { I0: true });
    expect(rt.snapshot().counters!.C0!.cv).toBe(1); // P só no scan da subida
    expect(rt.snapshot().bits.Q1).toBe(false);
    run(rt, 1, {});
    expect(rt.snapshot().bits.Q1).toBe(true); // descida
    expect(run(rt, 1, {}).Q1).toBe(false);
    run(rt, 1, { I0: true });
    expect(rt.snapshot().bits.Q1).toBe(false);
    expect(rt.snapshot().counters!.C0!.cv).toBe(2);
    expect(rt.snapshot().bits.M0).toBe(false);
    run(rt, 1, { I1: true });
    expect(rt.snapshot().bits.M0).toBe(true);
  });

  it('set com borda: cada toque alterna (flip-flop) via XOR em ST com R_TRIG', () => {
    const rt = new PlcRuntime(
      space,
      compileSt(
        `VAR B : R_TRIG; D : F_TRIG; END_VAR
         B(CLK := I0);
         D(CLK := I0);
         IF B.Q THEN Q0 := NOT Q0; END_IF;
         IF D.Q THEN MW1 := MW1 + 1; END_IF;`,
        space,
      ),
    );
    const tap = () => {
      run(rt, 2, { I0: true });
      run(rt, 2, {});
    };
    tap();
    expect(rt.snapshot().bits.Q0).toBe(true);
    tap();
    expect(rt.snapshot().bits.Q0).toBe(false);
    expect(rt.snapshot().words.MW1).toBe(2);
  });
});

describe('Matemática, LIMIT e SCALE', () => {
  it('ADD/SUB/MUL/DIV com EN; DIV por zero não escreve; destino AQ em float', () => {
    const rt = ladder(
      rung({ kind: 'add', address: 'MW0', in1: 'MW5', in2: 7 }),
      rung({ kind: 'sub', address: 'MW1', in1: 'MW5', in2: 'MW6' }),
      rung({ kind: 'mul', address: 'MW2', in1: 'MW5', in2: 1000 }), // satura
      rung({ kind: 'div', address: 'MW3', in1: 'MW5', in2: 'MW6' }),
      rung({ kind: 'div', address: 'AQ0', in1: 'MW5', in2: 4 }),
    );
    rt.writeExternal('MW5', 50);
    rt.writeExternal('MW6', 0);
    rt.writeExternal('MW3', 9);
    run(rt, 1, {});
    expect(rt.snapshot().words.MW0).toBe(0); // EN falso
    run(rt, 1, { I0: true });
    const w = rt.snapshot().words;
    expect([w.MW0, w.MW1, w.MW2, w.MW3]).toEqual([57, 50, 32767, 9]);
    expect(rt.snapshot().aout.AQ0).toBe(12.5);
    rt.writeExternal('MW6', 3);
    run(rt, 1, { I0: true });
    expect(rt.snapshot().words.MW3).toBe(17); // 16,67 arredondado
  });

  it('LIMIT e SCALE 4–20 mA → 0–100 % (com e sem clamp)', () => {
    const rt = ladder(
      always({ kind: 'limit', address: 'MW0', in: 'MW5', min: 10, max: 20 }),
      always({ kind: 'scale', address: 'AQ0', in: 'AI1', inMin: 4, inMax: 20, outMin: 0, outMax: 100 }),
      always({ kind: 'scale', address: 'AQ1', in: 'AI1', inMin: 4, inMax: 20, outMin: 0, outMax: 100, clamp: false }),
    );
    rt.writeExternal('MW5', 25);
    run(rt, 1, {}, { AI1: 12 });
    expect(rt.snapshot().words.MW0).toBe(20);
    expect(rt.snapshot().aout.AQ0).toBe(50);
    run(rt, 1, {}, { AI1: 2 });
    expect(rt.snapshot().aout.AQ0).toBe(0);
    expect(rt.snapshot().aout.AQ1).toBe(-12.5);
    run(rt, 1, {}, { AI1: null }); // sinal ausente: mantém
    expect(rt.snapshot().aout.AQ0).toBe(0);
  });

  it('erros: destino inválido, DIV por constante zero, SCALE faixa vazia, LIMIT invertido', () => {
    const issues = issuesOf(() =>
      compileLadder(
        [
          rung({ kind: 'add', address: 'Q0', in1: 1, in2: 2 }),
          rung({ kind: 'div', address: 'MW0', in1: 1, in2: 0 }),
          rung({ kind: 'scale', address: 'MW0', in: 'AI0', inMin: 4, inMax: 4, outMin: 0, outMax: 1 }),
          rung({ kind: 'limit', address: 'MW0', in: 'AI0', min: 5, max: 1 }),
          rung({ kind: 'mul', address: 'MW0', in1: 'XX9', in2: 1 }),
        ],
        space,
      ),
    );
    expect(issues.map((i) => i.rung)).toEqual([0, 1, 2, 3, 4]);
    expect(issues[0]!.message).toMatch(/MWx ou saída analógica AQx/);
    expect(issues[4]!.message).toMatch(/XX9/);
  });

  it('funções em ST: MIN, MAX, LIMIT, ABS, SCALE', () => {
    const rt = new PlcRuntime(
      space,
      compileSt('MW0 := MIN(MW5, 3); MW1 := MAX(MW5, 3); MW2 := LIMIT(0, MW5, 4); MW3 := ABS(0 - MW5); AQ0 := SCALE(AI1, 4, 20, 0, 100);', space),
    );
    rt.writeExternal('MW5', 9);
    run(rt, 1, {}, { AI1: 8 });
    const w = rt.snapshot().words;
    expect([w.MW0, w.MW1, w.MW2, w.MW3]).toEqual([3, 9, 4, 9]);
    expect(rt.snapshot().aout.AQ0).toBe(25);
    expect(issuesOf(() => compileSt('MW0 := LIMIT(1, 2);', space))[0]!.message).toMatch(/LIMIT espera 3/);
  });
});

/** Processo de 1ª ordem: dy/dt = (K·u − y)/tau, integrado no próprio teste. */
function simulateLoop(rt: PlcRuntime, ms: number, state: { y: number }, readU: () => number, K = 1, tau = 5, dt = 10) {
  for (let t = 0; t < ms; t += dt) {
    rt.scan(dt, {}, { AI0: state.y });
    state.y += ((K * readU() - state.y) / tau) * (dt / 1000);
  }
}

describe('PID', () => {
  const pid = (over: Partial<Extract<LadderOutput, { kind: 'pid' }>> = {}): LadderOutput => ({
    kind: 'pid', address: 'PID0', output: 'AQ0', sp: 'MW0', pv: 'AI0', kp: 2, ti: 3, td: 0, sampleMs: 100, outMin: 0, outMax: 10, ...over,
  });

  it('converge ao setpoint em um processo de 1ª ordem (Ladder, saída AQ)', () => {
    const rt = ladder(always(pid({ sp: 6 })));
    const s = { y: 0 };
    simulateLoop(rt, 60_000, s, () => rt.snapshot().aout.AQ0 ?? 0);
    expect(s.y).toBeCloseTo(6, 1);
    const snap = rt.snapshot().pids!.PID0!;
    expect(snap.sp).toBe(6);
    expect(snap.out).toBeGreaterThan(5.5);
    expect(snap.out).toBeLessThan(6.5);
  });

  it('determinístico: mesma entrada → mesma trajetória', () => {
    const trace = () => {
      const rt = ladder(always(pid({ sp: 4, td: 0.5 })));
      const s = { y: 0 };
      const out: number[] = [];
      for (let k = 0; k < 50; k++) {
        simulateLoop(rt, 200, s, () => rt.snapshot().aout.AQ0 ?? 0);
        out.push(rt.snapshot().aout.AQ0!);
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });

  it('respeita limites e anti-windup (sai da saturação logo que o erro inverte)', () => {
    const rt = ladder(always(pid({ sp: 50, outMax: 10, ti: 1 })));
    // processo não alcança o SP: saída satura em 10 por muito tempo
    for (let i = 0; i < 2000; i++) rt.scan(10, {}, { AI0: 0 });
    let snap = rt.snapshot().pids!.PID0!;
    expect(snap.out).toBe(10);
    expect(snap.i).toBeLessThanOrEqual(10 - snap.p + 1e-9); // integral não cresce sem limite
    // PV passa do SP: sem windup a saída cai imediatamente
    for (let i = 0; i < 10; i++) rt.scan(10, {}, { AI0: 60 });
    snap = rt.snapshot().pids!.PID0!;
    expect(snap.out).toBeLessThan(10);
  });

  it('amostragem: só recalcula a cada sampleMs de tempo virtual', () => {
    const rt = ladder(always(pid({ sp: 5, ti: 0, sampleMs: 100 })));
    rt.scan(10, {}, { AI0: 0 }); // 1ª execução calcula já
    expect(rt.snapshot().aout.AQ0).toBe(10);
    for (let i = 0; i < 9; i++) rt.scan(10, {}, { AI0: 4 }); // 90 ms: não recalcula
    expect(rt.snapshot().aout.AQ0).toBe(10);
    rt.scan(10, {}, { AI0: 4 }); // 100 ms
    expect(rt.snapshot().aout.AQ0).toBe(2);
  });

  it('ação direta (invert), manual sem degrau, EN falso congela, PV inválido mantém saída', () => {
    const rt = ladder({ branches: [[{ kind: 'nc', address: 'I2' }]], output: pid({ sp: 5, ti: 0, kp: 1, invert: true, manual: 'I3', manualValue: 'MW1', sampleMs: 0 }) });
    run(rt, 1, {}, { AI0: 8 });
    expect(rt.snapshot().aout.AQ0).toBe(3); // PV > SP → saída sobe
    rt.writeExternal('MW1', 7);
    run(rt, 1, { I3: true }, { AI0: 8 });
    expect(rt.snapshot().aout.AQ0).toBe(7);
    expect(rt.snapshot().pids!.PID0!.manual).toBe(true);
    run(rt, 1, { I2: true }, { AI0: 2 }); // EN falso
    expect(rt.snapshot().aout.AQ0).toBe(7);
    expect(rt.snapshot().pids!.PID0!.enabled).toBe(false);
    run(rt, 1, {}, { AI0: null });
    expect(rt.snapshot().aout.AQ0).toBe(7);
    expect(rt.snapshot().pids!.PID0!.fault).toBe(true);
  });

  it('PID em ST equivale ao Ladder e grava em MW (INT16)', () => {
    const st = new PlcRuntime(
      space,
      compileSt('VAR PID1 : PID; END_VAR PID1(SP := 6, PV := AI0, KP := 2, TI := T#3s, TD := 0, CYCLE := T#100ms, OUT_MIN := 0, OUT_MAX := 10, OUT => AQ1); MW2 := PID1.OUT * 100;', space),
    );
    const ld = ladder(always(pid({ sp: 6, address: 'PID1', output: 'AQ1' })));
    const a = { y: 0 };
    const b = { y: 0 };
    simulateLoop(st, 5000, a, () => st.snapshot().aout.AQ1 ?? 0);
    simulateLoop(ld, 5000, b, () => ld.snapshot().aout.AQ1 ?? 0);
    expect(a.y).toBe(b.y);
    expect(st.snapshot().words.MW2).toBe(Math.round(st.snapshot().aout.AQ1! * 100));
  });

  it('erros de compilação do PID', () => {
    const issues = issuesOf(() => compileLadder([always(pid({ address: 'PID9', output: 'Q0', outMin: 5, outMax: 5, ti: -1 }))], space));
    const msg = issues.map((i) => i.message).join('\n');
    expect(msg).toMatch(/não é uma malha PID/);
    expect(msg).toMatch(/destino "Q0"/);
    expect(msg).toMatch(/outMin deve ser menor/);
    expect(msg).toMatch(/Ti não pode ser negativo/);
    expect(issuesOf(() => compileSt('PID0(SP := 1, PV := AI0, KP := 1, OUT_MIN := 0, OUT_MAX := 1);', space))[0]!.message).toMatch(/OUT => AQx/);
  });
});

describe('ST: blocos com estado', () => {
  it('TP, CTU com .Q/.CV e CTUD com .QU/.QD', () => {
    const rt = new PlcRuntime(
      space,
      compileSt(
        `VAR T0 : TP; C1 : CTUD; END_VAR
         T0(IN := I0, PT := T#30ms);
         Q0 := T0.Q;
         C0(CU := I1, R := I2, PV := 2);
         Q1 := C0.Q;
         MW0 := C0.CV;
         C1(CU := I1, CD := I3, PV := 1);
         M0 := C1.QU; M1 := C1.QD;`,
        space,
      ),
    );
    expect(run(rt, 1, { I0: true }).Q0).toBe(true);
    expect(run(rt, 3, { I0: true }).Q0).toBe(false);
    run(rt, 1, { I1: true });
    run(rt, 1, {});
    run(rt, 1, { I1: true });
    expect(rt.snapshot().bits.Q1).toBe(true);
    expect(rt.snapshot().words.MW0).toBe(2);
    expect(rt.snapshot().bits.M0).toBe(true);
    expect(rt.snapshot().bits.M1).toBe(false);
  });

  it('erros: parâmetro inválido, instância duplicada, R_TRIG com nome de endereço', () => {
    expect(issuesOf(() => compileSt('C0(CU := I0, LD := I1, PV := 2);', space))[0]!.message).toMatch(/LD.*desconhecido/);
    expect(issuesOf(() => compileSt('C0(CU := I0, PV := 2); C0(CU := I1, PV := 2);', space))[0]!.message).toMatch(/contador C0 usado em mais de um lugar/);
    expect(issuesOf(() => compileSt('VAR I0 : R_TRIG; END_VAR', space))[0]!.message).toMatch(/escolha outro nome/);
    expect(issuesOf(() => compileSt('X(CLK := I0);', space))[0]!.message).toMatch(/não é um bloco chamável/);
  });
});

describe('Compatibilidade', () => {
  it('programa Ladder antigo (TON/TOF/MOVE) compila igual', () => {
    const rt = ladder(
      rung({ kind: 'ton', address: 'T0', presetMs: 20 }),
      rung({ kind: 'move', address: 'MW0', value: 42 }, 'T0'),
    );
    run(rt, 3, { I0: true });
    expect(rt.snapshot().words.MW0).toBe(42);
    expect(rt.snapshot().timers.T0).toEqual({ kind: 'ton', presetMs: 20, elapsedMs: 20, q: true });
  });

  it('CLP sem contadores/PID declarados recusa os blocos com mensagem clara', () => {
    const small: PlcAddressSpace = { ...space, counters: [], pids: [] };
    const issues = issuesOf(() => compileLadder([rung({ kind: 'ctu', address: 'C0', preset: 1 }), always(pid())], small));
    expect(issues.map((i) => i.message).join('\n')).toMatch(/este CLP não tem contadores[\s\S]*este CLP não tem PID/);
  });
});

function pid(over: Partial<Extract<LadderOutput, { kind: 'pid' }>> = {}): LadderOutput {
  return { kind: 'pid', address: 'PID0', output: 'AQ0', sp: 5, pv: 'AI0', kp: 1, ti: 1, td: 0, outMin: 0, outMax: 10, ...over };
}

describe('Ladder → ST', () => {
  it('conversão de um programa com todos os blocos compila e se comporta igual', async () => {
    const { ladderToSt } = await import('../src');
    const rungs: LadderRung[] = [
      { comment: 'selo', branches: [[{ kind: 'no', address: 'I0' }, { kind: 'nc', address: 'I1' }], [{ kind: 'no', address: 'Q0' }, { kind: 'nc', address: 'I1' }]], output: { kind: 'coil', address: 'Q0' } },
      rung({ kind: 'tp', address: 'T0', presetMs: 40 }, 'I2', 'p'),
      rung({ kind: 'tof', address: 'T1', presetMs: 'MW9' }, 'I2', 'n'),
      rung({ kind: 'ctud', address: 'C1', preset: 3, down: 'I3', reset: 'M5', load: 'M6' }, 'I2'),
      rung({ kind: 'ctd', address: 'C2', preset: 2, load: 'I3' }, 'I0', 'p'),
      { branches: [[{ kind: 'compare', address: 'C1.CV', op: '>=', value: 2 }]], output: { kind: 'set', address: 'M1' } },
      rung({ kind: 'reset', address: 'M1' }, 'I3'),
      always({ kind: 'scale', address: 'MW2', in: 'AI1', inMin: 4, inMax: 20, outMin: 0, outMax: 1000 }),
      always({ kind: 'sub', address: 'MW3', in1: 'MW2', in2: -5 }),
      always({ kind: 'limit', address: 'MW4', in: 'MW3', min: 0, max: 600 }),
      always({ kind: 'mul', address: 'MW5', in1: 'T0.ET', in2: 2 }),
      always({ kind: 'move', address: 'MW6', source: 'C1.CV' }),
      always({ kind: 'pid', address: 'PID0', output: 'AQ0', sp: 'MW8', pv: 'AI0', kp: 1.5, ti: 2, td: 0.1, sampleMs: 50, outMin: 0, outMax: 10, manual: 'M2', manualValue: 3, invert: true }),
      always({ kind: 'div', address: 'AQ1', in1: 'PID0.OUT', in2: 2 }),
    ];
    const st = ladderToSt(rungs);
    const a = new PlcRuntime(space, compileLadder(rungs, space));
    const b = new PlcRuntime(space, compileSt(st, space));
    for (const rt of [a, b]) {
      rt.writeExternal('MW8', 5);
      rt.writeExternal('MW9', 30);
    }
    // sequência pseudoaleatória determinística de entradas
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let k = 0; k < 400; k++) {
      const inputs = { I0: rnd() < 0.3, I1: rnd() < 0.1, I2: rnd() < 0.5, I3: rnd() < 0.1 };
      const analog = { AI0: rnd() * 10, AI1: rnd() < 0.05 ? null : 4 + rnd() * 16 };
      a.scan(10, inputs, analog);
      b.scan(10, inputs, analog);
      const sa = a.snapshot();
      const sb = b.snapshot();
      expect({ ...sb, scans: 0 }).toEqual({ ...sa, scans: 0 });
    }
    expect(st).toMatch(/VAR .*P_R2_0_0 : R_TRIG;.*END_VAR/);
  });
});
