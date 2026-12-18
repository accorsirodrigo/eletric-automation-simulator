import type { AvrPin } from './atmega328p';

/**
 * Mapa de pinos do Arduino Uno (rótulo da placa → porta/bit do ATmega328P).
 * D0–D7 = PORTD, D8–D13 = PORTB0–5, A0–A5 = PORTC0–5 (canais 0–5 do ADC).
 */
export const UNO_PINS: Record<string, AvrPin & { adc?: number }> = {
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`D${i}`, { port: 'D' as const, bit: i }])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`D${i + 8}`, { port: 'B' as const, bit: i }])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A${i}`, { port: 'C' as const, bit: i, adc: i }])),
};
