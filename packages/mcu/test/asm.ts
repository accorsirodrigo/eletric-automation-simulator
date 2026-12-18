/**
 * Montador AVR mínimo para testes: gera programas pequenos e exatos sem toolchain externo.
 * Só as instruções usadas nos testes. Endereços de E/S no espaço de I/O (IN/OUT/SBI/CBI).
 */
export const IO = { PINB: 0x03, DDRB: 0x04, PORTB: 0x05, PINC: 0x06, DDRC: 0x07, PORTC: 0x08, PIND: 0x09, DDRD: 0x0a, PORTD: 0x0b, TCCR0A: 0x24, TCCR0B: 0x25, OCR0A: 0x27 } as const;
/** Endereços no espaço de dados (STS/LDS). */
export const MEM = { ADCL: 0x78, ADCH: 0x79, ADCSRA: 0x7a, ADMUX: 0x7c, UCSR0A: 0xc0, UCSR0B: 0xc1, UBRR0L: 0xc4, UDR0: 0xc6 } as const;

export class Asm {
  private words: number[] = [];
  private labels = new Map<string, number>();
  private fixups: { at: number; label: string; kind: 'rjmp' | 'brne' | 'rcall' }[] = [];

  label(name: string): this {
    this.labels.set(name, this.words.length);
    return this;
  }
  ldi(d: number, k: number): this {
    return this.w(0xe000 | ((k & 0xf0) << 4) | ((d - 16) << 4) | (k & 0x0f));
  }
  out(a: number, r: number): this {
    return this.w(0xb800 | ((a & 0x30) << 5) | (r << 4) | (a & 0x0f));
  }
  in(d: number, a: number): this {
    return this.w(0xb000 | ((a & 0x30) << 5) | (d << 4) | (a & 0x0f));
  }
  sbi(a: number, b: number): this {
    return this.w(0x9a00 | (a << 3) | b);
  }
  cbi(a: number, b: number): this {
    return this.w(0x9800 | (a << 3) | b);
  }
  sbic(a: number, b: number): this {
    return this.w(0x9900 | (a << 3) | b);
  }
  sbis(a: number, b: number): this {
    return this.w(0x9b00 | (a << 3) | b);
  }
  sts(k: number, r: number): this {
    return this.w(0x9200 | (r << 4)).w(k);
  }
  lds(d: number, k: number): this {
    return this.w(0x9000 | (d << 4)).w(k);
  }
  dec(d: number): this {
    return this.w(0x940a | (d << 4));
  }
  nop(): this {
    return this.w(0);
  }
  rjmp(label: string): this {
    this.fixups.push({ at: this.words.length, label, kind: 'rjmp' });
    return this.w(0xc000);
  }
  rcall(label: string): this {
    this.fixups.push({ at: this.words.length, label, kind: 'rcall' });
    return this.w(0xd000);
  }
  ret(): this {
    return this.w(0x9508);
  }
  brne(label: string): this {
    this.fixups.push({ at: this.words.length, label, kind: 'brne' });
    return this.w(0xf401);
  }
  bytes(): Uint8Array {
    const words = [...this.words];
    for (const f of this.fixups) {
      const target = this.labels.get(f.label);
      if (target === undefined) throw new Error(`rótulo ${f.label}`);
      const k = target - f.at - 1;
      words[f.at] = f.kind === 'rjmp' ? 0xc000 | (k & 0x0fff) : f.kind === 'rcall' ? 0xd000 | (k & 0x0fff) : 0xf401 | ((k & 0x7f) << 3);
    }
    const out = new Uint8Array(words.length * 2);
    words.forEach((w, i) => {
      out[i * 2] = w & 0xff;
      out[i * 2 + 1] = w >> 8;
    });
    return out;
  }
  private w(word: number): this {
    this.words.push(word & 0xffff);
    return this;
  }
}
