/**
 * Spike de desempenho do emulador AVR (F7.1, ADR 0011): quantos MHz efetivos o avr8js
 * entrega aqui, e a fração do tempo real de um Arduino de 16 MHz.
 * Uso: npx tsx scripts/bench-mcu.ts [ms simulados]
 */
import { Atmega328p, UNO_PINS } from '@quadrolab/mcu';

// laço com Timer0 em fast PWM + pisca por software (carga parecida com um sketch com delay())
function program(): Uint8Array {
  const w = [
    0x9a25, // sbi DDRB,5
    0x9a56, // sbi DDRD,6
    0xe30f, // ldi r16,63
    0xbd07, // out OCR0A,r16
    0xe803, // ldi r16,0x83
    0xbd04, // out TCCR0A,r16
    0xe003, // ldi r16,0x03
    0xbd05, // out TCCR0B,r16
    0x9a2d, // top: sbi PORTB,5
    0xef1f, // ldi r17,255
    0x951a, // w1: dec r17
    0xf7f1, // brne w1
    0x982d, // cbi PORTB,5
    0xef1f, // ldi r17,255
    0x951a, // w2: dec r17
    0xf7f1, // brne w2
    0xcff7, // rjmp top
  ];
  const b = new Uint8Array(w.length * 2);
  w.forEach((x, i) => ((b[i * 2] = x & 0xff), (b[i * 2 + 1] = x >> 8)));
  return b;
}

const ms = Number(process.argv[2] ?? 2000);
const mcu = new Atmega328p(program());
const quantum = 1; // ms de tempo virtual por fatia (como a engine fará)
const t0 = performance.now();
for (let t = 0; t < ms; t += quantum) {
  mcu.run(quantum);
  mcu.takeActivity(UNO_PINS.D13!);
  mcu.takeActivity(UNO_PINS.D6!);
}
const wall = performance.now() - t0;
const mhz = mcu.cycles / (wall / 1000) / 1e6;
console.log(`${ms} ms simulados em ${wall.toFixed(0)} ms reais → ${mhz.toFixed(1)} MHz efetivos = ${(ms / wall).toFixed(2)}× tempo real`);
