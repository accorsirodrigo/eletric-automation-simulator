import {
  AVRADC,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  adcConfig,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import { parseIntelHex } from './ihex';

export type AvrPort = 'B' | 'C' | 'D';

/** Pino físico do ATmega328P: porta + bit. */
export interface AvrPin {
  port: AvrPort;
  bit: number;
}

/** Situação de um pino vista de fora do chip. */
export type PinMode = 'output-low' | 'output-high' | 'input' | 'input-pullup';

/** Atividade de um pino numa janela de tempo (para PWM como valor médio). */
export interface PinActivity {
  /** Fração do tempo em nível alto (0..1) na janela. */
  duty: number;
  /** Quantidade de bordas (trocas de nível) na janela. */
  edges: number;
}

const FLASH_BYTES = 32 * 1024;


/**
 * ATmega328P (Arduino Uno) emulado com avr8js, dirigido por tempo virtual.
 * Não lê relógio real: `run(ms)` executa exatamente os ciclos correspondentes.
 */
export class Atmega328p {
  readonly clockHz: number;
  private cpu: CPU;
  private ports!: Record<AvrPort, AVRIOPort>;
  private adc!: AVRADC;
  private usart!: AVRUSART;
  private readonly flash: Uint16Array;
  /** Bytes que o firmware transmitiu pela serial e ainda não foram lidos. */
  private txBuffer: number[] = [];
  /** Medição de atividade por pino ("B5" → nível atual, ciclo da última troca, acumulados). */
  /** Pinos soltos (sem nível externo): seguem o pull-up interno. */
  private floating = new Set<string>();
  private activity = new Map<string, { level: boolean; since: number; high: number; edges: number; windowStart: number }>();

  constructor(firmware: Uint8Array | string, clockHz = 16_000_000) {
    const image = typeof firmware === 'string' ? parseIntelHex(firmware, FLASH_BYTES).bytes : firmware;
    if (image.length > FLASH_BYTES) throw new Error(`Firmware maior que a flash (${FLASH_BYTES} bytes)`);
    const padded = new Uint8Array(FLASH_BYTES).fill(0xff);
    padded.set(image);
    this.flash = new Uint16Array(padded.buffer);
    this.clockHz = clockHz;
    this.cpu = this.build();
  }

  private build(): CPU {
    const cpu = new CPU(new Uint16Array(this.flash));
    this.ports = { B: new AVRIOPort(cpu, portBConfig), C: new AVRIOPort(cpu, portCConfig), D: new AVRIOPort(cpu, portDConfig) };
    new AVRTimer(cpu, timer0Config);
    new AVRTimer(cpu, timer1Config);
    new AVRTimer(cpu, timer2Config);
    this.adc = new AVRADC(cpu, adcConfig);
    this.usart = new AVRUSART(cpu, usart0Config, this.clockHz);
    this.usart.onByteTransmit = (b) => this.txBuffer.push(b);
    this.activity.clear();
    this.floating.clear();
    for (const port of ['B', 'C', 'D'] as const) {
      this.ports[port].addListener(() => this.track(port));
    }
    return cpu;
  }

  /** Partida a frio (alimentação ou botão RESET): zera CPU, periféricos e serial. */
  reset(): void {
    this.cpu = this.build();
    this.txBuffer = [];
  }

  /** Ciclos executados desde o reset. */
  get cycles(): number {
    return this.cpu.cycles;
  }

  /** Tempo do chip desde o reset, em ms. */
  get timeMs(): number {
    return (this.cpu.cycles * 1000) / this.clockHz;
  }

  /** Executa até o chip atingir `cycles` ciclos desde o reset (instruções são atômicas). */
  runUntilCycles(cycles: number): void {
    const cpu = this.cpu;
    while (cpu.cycles < cycles) {
      avrInstruction(cpu);
      cpu.tick();
    }
  }

  /** Executa `ms` de tempo virtual. */
  run(ms: number): void {
    this.runUntilCycles(this.cpu.cycles + Math.round((ms * this.clockHz) / 1000));
  }

  /** Como o firmware configurou o pino. */
  pinMode(pin: AvrPin): PinMode {
    switch (this.ports[pin.port].pinState(pin.bit)) {
      case PinState.High:
        return 'output-high';
      case PinState.Low:
        return 'output-low';
      case PinState.InputPullUp:
        return 'input-pullup';
      default:
        return 'input';
    }
  }

  /**
   * Nível imposto de fora num pino (só tem efeito em pinos de entrada).
   * null = pino solto: lê 1 com o pull-up interno ligado e 0 sem ele, acompanhando
   * o firmware na hora em que ele liga/desliga o pull-up.
   */
  setPinInput(pin: AvrPin, value: boolean | null): void {
    const key = `${pin.port}${pin.bit}`;
    if (value === null) {
      this.floating.add(key);
      this.ports[pin.port].setPin(pin.bit, this.ports[pin.port].pinState(pin.bit) === PinState.InputPullUp);
    } else {
      this.floating.delete(key);
      this.ports[pin.port].setPin(pin.bit, value);
    }
  }

  /** Tensão (V) num canal do ADC (0..7). Referência AVCC = 5 V. */
  setAnalogVoltage(channel: number, volts: number): void {
    // 5 V exatos dariam 1024, que estoura os 10 bits: o topo da escala é 1023/1024 da referência
    this.adc.channelValues[channel] = Math.max(0, Math.min((5 * 1023) / 1024, volts));
  }

  /** Bytes transmitidos pelo firmware desde a última leitura (e esvazia o buffer). */
  readSerial(): Uint8Array {
    const out = Uint8Array.from(this.txBuffer);
    this.txBuffer = [];
    return out;
  }

  /**
   * Coloca bytes na recepção da serial (RX), um por vez conforme o firmware lê.
   * Retorna quantos foram aceitos agora (o resto fica para depois).
   */
  writeSerial(bytes: ArrayLike<number>): number {
    let n = 0;
    for (let i = 0; i < bytes.length; i++) {
      if (!this.usart.writeByte(bytes[i]!)) break;
      n++;
    }
    return n;
  }

  /** Mede a atividade de um pino desde a última chamada (abre uma nova janela). */
  takeActivity(pin: AvrPin): PinActivity {
    const key = `${pin.port}${pin.bit}`;
    const a = this.ensure(pin.port, pin.bit);
    const now = this.cpu.cycles;
    const span = now - a.windowStart;
    const high = a.high + (a.level ? now - a.since : 0);
    const duty = span > 0 ? high / span : a.level ? 1 : 0;
    const edges = a.edges;
    this.activity.set(key, { level: a.level, since: now, high: 0, edges: 0, windowStart: now });
    return { duty, edges };
  }

  private ensure(port: AvrPort, bit: number) {
    const key = `${port}${bit}`;
    let a = this.activity.get(key);
    if (!a) {
      const level = this.ports[port].pinState(bit) === PinState.High;
      a = { level, since: this.cpu.cycles, high: 0, edges: 0, windowStart: this.cpu.cycles };
      this.activity.set(key, a);
    }
    return a;
  }

  /** Listener de porta: registra bordas dos pinos em saída (inclui PWM dos timers). */
  private track(port: AvrPort): void {
    const now = this.cpu.cycles;
    for (let bit = 0; bit < 8; bit++) {
      const state = this.ports[port].pinState(bit);
      if (this.floating.has(`${port}${bit}`)) this.ports[port].setPin(bit, state === PinState.InputPullUp);
      const a = this.ensure(port, bit);
      const level = state === PinState.High;
      if (level === a.level) continue;
      if (a.level) a.high += now - a.since;
      a.level = level;
      a.since = now;
      a.edges++;
    }
  }
}

