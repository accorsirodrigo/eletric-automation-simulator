import { describe, expect, it } from 'vitest';
import { Atmega328p, HexError, UNO_PINS, parseIntelHex, toIntelHex } from '../src';
import { Asm, IO, MEM } from './asm';

const D13 = UNO_PINS.D13!;
const D2 = UNO_PINS.D2!;
const D6 = UNO_PINS.D6!;

describe('Intel HEX', () => {
  it('ida e volta', () => {
    const prog = new Asm().sbi(IO.DDRB, 5).label('l').rjmp('l').bytes();
    const img = parseIntelHex(toIntelHex(prog));
    expect(img.used).toBe(prog.length);
    expect([...img.bytes.subarray(0, prog.length)]).toEqual([...prog]);
    expect(img.bytes[prog.length]).toBe(0xff);
  });

  it('recusa checksum errado, lixo, falta de fim e endereço fora da flash', () => {
    const ok = toIntelHex(new Asm().nop().bytes());
    const bad = ok.replace(/^(:.{8})(..)/, (_, a: string, b: string) => a + (b === '00' ? '01' : '00'));
    expect(() => parseIntelHex(bad)).toThrow(/checksum/);
    expect(() => parseIntelHex('void setup() {}')).toThrow(HexError);
    expect(() => parseIntelHex(ok.replace(':00000001FF', ''))).toThrow(/registro de fim/);
    expect(() => parseIntelHex(':020000040001F9\n:0100000000FF\n:00000001FF\n')).toThrow(/fim da flash/);
    expect(() => parseIntelHex('')).toThrow(/vazio/);
  });

  it('erro informa a linha', () => {
    try {
      parseIntelHex(':0100000000FF\n:zz\n:00000001FF');
      expect.unreachable();
    } catch (e) {
      expect((e as HexError).line).toBe(2);
    }
  });
});

describe('ATmega328P em tempo virtual', () => {
  it('pisca D13 (PB5) com período exato em ciclos', () => {
    // laço: liga, espera, desliga, espera. Espera = 200 × (DEC 1 + BRNE 2) ≈ 600 ciclos
    const a = new Asm().sbi(IO.DDRB, 5).label('top').sbi(IO.PORTB, 5).ldi(16, 200).label('w1').dec(16).brne('w1').cbi(IO.PORTB, 5).ldi(16, 200).label('w2').dec(16).brne('w2').rjmp('top');
    const mcu = new Atmega328p(toIntelHex(a.bytes()));
    expect(mcu.pinMode(D13)).toBe('input');
    mcu.runUntilCycles(10);
    expect(mcu.pinMode(D13)).toBe('output-high');
    mcu.runUntilCycles(700);
    expect(mcu.pinMode(D13)).toBe('output-low');
    // determinismo: o mesmo firmware em passos diferentes chega ao mesmo estado
    const b = new Atmega328p(a.bytes());
    for (let i = 0; i < 10; i++) b.runUntilCycles(70 * (i + 1));
    expect(b.pinMode(D13)).toBe(mcu.pinMode(D13));
    expect(mcu.takeActivity(D13).edges).toBeGreaterThanOrEqual(2);
  });

  it('lê entrada com pull-up interno e copia para a saída', () => {
    // D2 entrada com pull-up; D13 = D2
    const a = new Asm().sbi(IO.PORTD, 2).sbi(IO.DDRB, 5).label('l').sbic(IO.PIND, 2).sbi(IO.PORTB, 5).sbis(IO.PIND, 2).cbi(IO.PORTB, 5).rjmp('l');
    const mcu = new Atmega328p(a.bytes());
    mcu.run(0.01);
    expect(mcu.pinMode(D2)).toBe('input-pullup');
    mcu.setPinInput(D2, true);
    mcu.run(0.01);
    expect(mcu.pinMode(D13)).toBe('output-high');
    mcu.setPinInput(D2, false);
    mcu.run(0.01);
    expect(mcu.pinMode(D13)).toBe('output-low');
  });

  it('transmite pela serial (USART0)', () => {
    const a = new Asm().ldi(16, 103).sts(MEM.UBRR0L, 16).ldi(16, 0x08).sts(MEM.UCSR0B, 16).ldi(16, 0x4f).sts(MEM.UDR0, 16).label('l').rjmp('l');
    const mcu = new Atmega328p(a.bytes());
    mcu.run(5);
    expect(new TextDecoder().decode(mcu.readSerial())).toBe('O');
    expect(mcu.readSerial().length).toBe(0);
  });

  it('converte tensão no ADC (A0)', () => {
    // AVCC como referência + ADLAR (ADCH = 8 bits altos), canal 0, conversão contínua (auto-trigger livre);
    // o laço copia ADCH para a PORTD
    const prog = new Asm()
      .ldi(16, 0xff).out(IO.DDRD, 16)
      .ldi(16, 0x60).sts(MEM.ADMUX, 16)
      .ldi(16, 0xe7).sts(MEM.ADCSRA, 16)
      .label('l').lds(17, MEM.ADCH).out(IO.PORTD, 17).rjmp('l');
    const mcu = new Atmega328p(prog.bytes());
    mcu.setAnalogVoltage(0, 2.5);
    mcu.run(1);
    // 2,5 V de 5 V → 512 → ADCH = 128 → só D7 alto
    const levels = Array.from({ length: 8 }, (_, i) => mcu.pinMode(UNO_PINS[`D${i}`]!) === 'output-high');
    expect(levels).toEqual([false, false, false, false, false, false, false, true]);
  });

  it('PWM do Timer0 em D6 vira duty médio', () => {
    // fast PWM, OC0A não invertido, prescaler 64, OCR0A = 63 → duty = 64/256 = 25 %
    const a = new Asm().sbi(IO.DDRD, 6).ldi(16, 63).out(IO.OCR0A, 16).ldi(16, 0x83).out(IO.TCCR0A, 16).ldi(16, 0x03).out(IO.TCCR0B, 16).label('l').rjmp('l');
    const mcu = new Atmega328p(a.bytes());
    mcu.run(2);
    mcu.takeActivity(D6);
    mcu.run(20);
    const act = mcu.takeActivity(D6);
    expect(act.edges).toBeGreaterThan(10);
    expect(act.duty).toBeCloseTo(0.25, 2);
  });

  it('reset volta ao início', () => {
    const a = new Asm().sbi(IO.DDRB, 5).sbi(IO.PORTB, 5).label('l').rjmp('l');
    const mcu = new Atmega328p(a.bytes());
    mcu.run(0.01);
    expect(mcu.pinMode(D13)).toBe('output-high');
    mcu.reset();
    expect(mcu.cycles).toBe(0);
    expect(mcu.pinMode(D13)).toBe('input');
  });
});
