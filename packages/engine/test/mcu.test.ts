import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROJECT_FORMAT_VERSION, type ComponentInstance, type Project } from '@quadrolab/core';
import { createRegistryFromDir } from '@quadrolab/core/node';
import { HexError, toIntelHex } from '@quadrolab/mcu';
import { Simulation } from '../src';
import { Asm, IO, MEM } from '../../mcu/test/asm';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));

const hex = (a: Asm) => ({ format: 'ihex' as const, name: 'teste.hex', hex: toIntelHex(a.bytes()) });

/** Bancada: fonte 5 V alimentando o Uno; peças e fios extras por teste. */
function bench(program: Asm | null, extra: ComponentInstance[] = [], wires: [string, string][] = []): Project {
  const all: [string, string][] = [
    ['G5.5V', 'U1.5V'],
    ['G5.GND', 'U1.GND'],
    ...wires,
  ];
  return {
    formatVersion: PROJECT_FORMAT_VERSION,
    name: 'arduino',
    components: [{ id: 'G5', type: 'power-supply-5vdc' }, { id: 'U1', type: 'arduino-uno', ...(program ? { firmware: hex(program) } : {}) }, ...extra],
    wires: all.map(([a, b], i) => {
      const [fc, ft] = a.split('.') as [string, string];
      const [tc, tt] = b.split('.') as [string, string];
      return { id: `w${i}`, from: { component: fc, terminal: ft }, to: { component: tc, terminal: tt } };
    }),
  } as Project;
}

/** Pisca D13 com meio período de ~12,2 ms (255 × 255 × 3 ciclos). */
const blink = () =>
  new Asm()
    .sbi(IO.DDRB, 5)
    .label('top').sbi(IO.PORTB, 5).rcall('delay').cbi(IO.PORTB, 5).rcall('delay').rjmp('top')
    .label('delay').ldi(17, 255).label('o').ldi(16, 255).label('i').dec(16).brne('i').dec(17).brne('o').ret();

/** D13 = D2 (D2 com pull-up interno). */
const mirror = () => new Asm().sbi(IO.PORTD, 2).sbi(IO.DDRB, 5).label('l').sbic(IO.PIND, 2).sbi(IO.PORTB, 5).sbis(IO.PIND, 2).cbi(IO.PORTB, 5).rjmp('l');

/** D13 em HIGH e para. */
const high13 = () => new Asm().sbi(IO.DDRB, 5).sbi(IO.PORTB, 5).label('l').rjmp('l');

describe('Arduino Uno na bancada (behavior mcu)', () => {
  it('pisca: LED externo e LED L acompanham o D13 em tempo virtual', () => {
    const sim = new Simulation(registry, bench(blink(), [{ id: 'D1', type: 'led-5v-red' }], [['U1.D13', 'D1.A'], ['D1.K', 'G5.GND']]));
    expect(sim.getState('U1', 'powered')).toBe(true);
    sim.advance(2);
    expect(sim.getState('D1', 'lit')).toBe(true);
    expect(sim.getState('U1', 'ledL')).toBe(true);
    sim.advance(13);
    expect(sim.getState('D1', 'lit')).toBe(false);
    let toggles = 0;
    sim.onChange((c) => c.component === 'D1' && toggles++);
    sim.advance(245); // ~20 meio-períodos
    expect(toggles).toBeGreaterThanOrEqual(19);
    expect(toggles).toBeLessThanOrEqual(22);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('determinístico: um advance grande = vários pequenos', () => {
    const a = new Simulation(registry, bench(blink(), [{ id: 'D1', type: 'led-5v-red' }], [['U1.D13', 'D1.A'], ['D1.K', 'G5.GND']]));
    const b = new Simulation(registry, bench(blink(), [{ id: 'D1', type: 'led-5v-red' }], [['U1.D13', 'D1.A'], ['D1.K', 'G5.GND']]));
    a.advance(137);
    for (let i = 0; i < 137; i++) b.advance(1);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(b.mcuStatus('U1').timeMs).toBe(a.mcuStatus('U1').timeMs);
  });

  it('botão para o GND com pull-up interno', () => {
    const sim = new Simulation(registry, bench(mirror(), [{ id: 'S1', type: 'pushbutton-no' }], [['U1.D2', 'S1.13'], ['S1.14', 'G5.GND']]));
    sim.advance(2);
    expect(sim.getState('U1', 'ledL')).toBe(true); // solto: pull-up lê 1
    sim.setState('S1', 'pressed', true);
    sim.advance(2);
    expect(sim.getState('U1', 'ledL')).toBe(false);
    sim.setState('S1', 'pressed', false);
    sim.advance(2);
    expect(sim.getState('U1', 'ledL')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('entrada sem pull-up ligada só a um botão flutua (aviso) e lê 0', () => {
    const p = new Asm().sbi(IO.DDRB, 5).label('l').sbic(IO.PIND, 2).sbi(IO.PORTB, 5).sbis(IO.PIND, 2).cbi(IO.PORTB, 5).rjmp('l');
    const sim = new Simulation(registry, bench(p, [{ id: 'S1', type: 'pushbutton-no' }], [['U1.D2', 'S1.13'], ['S1.14', 'G5.5V']]));
    sim.advance(3);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('floating-input');
    expect(sim.getState('U1', 'ledL')).toBe(false);
    sim.setState('S1', 'pressed', true);
    sim.advance(2);
    expect(sim.getState('U1', 'ledL')).toBe(true);
    expect(sim.lastResult.faults.map((f) => f.kind)).not.toContain('floating-input');
  });

  it('24 V num pino de entrada: sobretensão e lê 0', () => {
    const sim = new Simulation(
      registry,
      bench(mirror(), [{ id: 'G24', type: 'power-supply-24vdc' }, { id: 'S1', type: 'pushbutton-no' }], [['G24.M', 'G5.GND'], ['G24.L+', 'S1.13'], ['S1.14', 'U1.D2']]),
    );
    sim.advance(2);
    sim.setState('S1', 'pressed', true);
    sim.advance(2);
    const f = sim.lastResult.faults.find((x) => x.kind === 'input-overvoltage');
    expect(f?.message).toMatch(/D2.*24 V/);
    expect(sim.getState('U1', 'ledL')).toBe(false);
  });

  it('pino em saída ligado ao GND: curto-circuito', () => {
    const sim = new Simulation(registry, bench(high13(), [], [['U1.D13', 'G5.GND']]));
    sim.advance(2);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('short-circuit');
  });

  it('orçamento de corrente por pino: 15 mA ok, módulo relé de 70 mA no pino estoura 20 mA', () => {
    const ok = new Simulation(registry, bench(high13(), [{ id: 'D1', type: 'led-5v-red' }], [['U1.D13', 'D1.A'], ['D1.K', 'G5.GND']]));
    ok.advance(2);
    expect(ok.lastResult.faults).toEqual([]);
    const over = new Simulation(registry, bench(high13(), [{ id: 'K1', type: 'relay-module-5v-1ch' }], [['U1.D13', 'K1.IN'], ['K1.GND', 'G5.GND']]));
    over.advance(2);
    expect(over.getState('K1', 'energized')).toBe(true);
    expect(over.lastResult.faults.find((f) => f.kind === 'overload')?.message).toMatch(/U1.*pino D13.*70 mA.*limite 20 mA/);
  });

  it('módulo relé ativo em nível baixo: LOW aciona, HIGH desliga; pino drena a corrente', () => {
    // D8 (PB0): HIGH antes de virar saída, espera, depois LOW
    const p = new Asm().sbi(IO.PORTB, 0).sbi(IO.DDRB, 0).ldi(17, 255).label('o').ldi(16, 255).label('i').dec(16).brne('i').dec(17).brne('o').cbi(IO.PORTB, 0).label('l').rjmp('l');
    const sim = new Simulation(registry, bench(p, [{ id: 'K1', type: 'relay-module-5v-1ch-low' }], [['G5.5V', 'K1.VCC'], ['G5.GND', 'K1.GND'], ['U1.D8', 'K1.IN']]));
    expect(sim.getState('K1', 'energized')).toBe(false); // pino em alta impedância na partida
    sim.advance(5);
    expect(sim.getState('K1', 'energized')).toBe(false);
    sim.advance(10);
    expect(sim.getState('K1', 'energized')).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('ADC lê a fonte analógica (limitada a 5 V com aviso)', () => {
    // como o analogRead(): dispara uma conversão (ADSC), espera > 13 × 128 ciclos, lê ADCH (ADLAR)
    const p = new Asm()
      .ldi(16, 0xff).out(IO.DDRD, 16).ldi(16, 0x60).sts(MEM.ADMUX, 16)
      .label('l').ldi(16, 0xc7).sts(MEM.ADCSRA, 16)
      .ldi(17, 3).label('o').ldi(18, 255).label('i').dec(18).brne('i').dec(17).brne('o')
      .lds(17, MEM.ADCH).out(IO.PORTD, 17).rjmp('l');
    const sim = new Simulation(registry, bench(p, [{ id: 'B1', type: 'analog-source-0-10v', states: { value: 2.5 } }], [['B1.SIG', 'U1.A0'], ['B1.COM', 'G5.GND']]));
    sim.advance(3);
    const drive = (t: string) => sim.mcuStatus('U1').pins[t]!.drive;
    expect(['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'].map(drive)).toEqual([...Array(7).fill('output-low'), 'output-high']);
    sim.setState('B1', 'value', 8);
    sim.advance(3);
    expect(['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'].map(drive)).toEqual(Array(8).fill('output-high'));
    expect(sim.lastResult.faults.find((f) => f.kind === 'input-overvoltage')?.message).toMatch(/A0/);
  });

  it('PWM no D6 conta como ligado e publica o duty', () => {
    const p = new Asm().sbi(IO.DDRD, 6).ldi(16, 63).out(IO.OCR0A, 16).ldi(16, 0x83).out(IO.TCCR0A, 16).ldi(16, 0x03).out(IO.TCCR0B, 16).label('l').rjmp('l');
    const sim = new Simulation(registry, bench(p, [{ id: 'D1', type: 'led-5v-red' }], [['U1.D6', 'D1.A'], ['D1.K', 'G5.GND']]));
    sim.advance(40);
    const st = sim.mcuStatus('U1').pins.D6!;
    expect(st.drive).toBe('pwm');
    expect(st.duty).toBeCloseTo(0.25, 1);
    expect(sim.getState('D1', 'lit')).toBe(true);
  });

  it('serial: o que o firmware transmite chega ao monitor', () => {
    const p = new Asm().ldi(16, 103).sts(MEM.UBRR0L, 16).ldi(16, 0x08).sts(MEM.UCSR0B, 16).ldi(16, 0x4f).sts(MEM.UDR0, 16).label('l').rjmp('l');
    const sim = new Simulation(registry, bench(p));
    sim.advance(5);
    expect(sim.mcuSerialTake('U1')).toBe('O');
    expect(sim.mcuSerialTake('U1')).toBe('');
  });

  it('sem alimentação ou em RESET os pinos ficam em alta impedância e o firmware reinicia', () => {
    const sim = new Simulation(registry, bench(blink(), [{ id: 'D1', type: 'led-5v-red' }], [['U1.D13', 'D1.A'], ['D1.K', 'G5.GND']]));
    sim.advance(2);
    expect(sim.getState('D1', 'lit')).toBe(true);
    sim.setState('U1', 'reset', true);
    expect(sim.getState('D1', 'lit')).toBe(false);
    expect(sim.mcuStatus('U1').running).toBe(false);
    sim.advance(50);
    expect(sim.getState('D1', 'lit')).toBe(false);
    sim.setState('U1', 'reset', false);
    sim.advance(2);
    expect(sim.getState('D1', 'lit')).toBe(true); // recomeçou do início (liga primeiro)
    expect(sim.mcuStatus('U1').timeMs).toBeCloseTo(2, 0);
  });

  it('firmware: ausente não roda; inválido vira falha; setFirmware valida', () => {
    const none = new Simulation(registry, bench(null));
    none.advance(5);
    expect(none.mcuStatus('U1')).toMatchObject({ firmware: null, running: false });
    const p = bench(null);
    p.components[1]!.firmware = { format: 'ihex', name: 'ruim.hex', hex: 'isto não é hex' };
    const bad = new Simulation(registry, p);
    expect(bad.lastResult.faults.find((f) => f.kind === 'firmware')?.message).toMatch(/U1: firmware inválido/);
    expect(() => none.setFirmware('U1', { format: 'ihex', name: 'x', hex: ':zz' })).toThrow(HexError);
    none.setFirmware('U1', hex(high13()));
    none.advance(2);
    expect(none.getState('U1', 'ledL')).toBe(true);
  });
});
