import {
  resolvePlcSystems,
  validateProject,
  type PlcSystem,
  type McuBehavior,
  type McuFirmware,
  type ComponentManifest,
  type ComponentRegistry,
  type PlcProgram,
  type PlcRuntimeBehavior,
  type ProcessBehavior,
  type Project,
  type StateDef,
  type TimerBehavior,
} from '@quadrolab/core';
import { Atmega328p, type PinMode } from '@quadrolab/mcu';
import { PlcRuntime, addressSpaceOf, compileProgram, type PlcMemorySnapshot } from '@quadrolab/plc';
import { UnionFind } from './union-find';

export type StateValue = boolean | number;

export interface Fault {
  kind: 'short-circuit' | 'oscillation' | 'voltage-mismatch' | 'input-overvoltage' | 'reverse-polarity' | 'overload' | 'floating-input' | 'firmware';
  message: string;
  components: string[];
}

export interface SolveResult {
  iterations: number;
  stable: boolean;
  faults: Fault[];
}

export interface StateChange {
  component: string;
  state: string;
  value: StateValue;
  previous: StateValue;
  source: 'external' | 'engine';
}

export interface SimulationOptions {
  /** Máximo de iterações por solução (evita laço infinito em circuitos oscilantes). */
  maxIterations?: number;
  /** Resolver automaticamente após setState (padrão true). */
  autoSolve?: boolean;
}

interface PotentialLabel {
  /** Rótulo exibido/único, ex.: "G1+", "G1-", "F1~L2". */
  label: string;
  source: string;
  component: string;
  terminal: string;
  /** Classe de potencial: rótulos de classes diferentes na mesma rede = curto. */
  cls: string;
  phaseIndex?: number;
}

interface SourceInfo {
  key: string;
  component: string;
  kind: 'dc' | 'three-phase';
  voltage: number;
  /** Capacidade declarada (power-source.maxCurrentMa). */
  maxCurrentMa?: number;
  labels: PotentialLabel[];
}

/** Carga energizada que declara consumo (orçamento de corrente). */
interface Draw {
  component: string;
  /** Identifica a carga (componente:estado; o estado é escrito por uma só carga). */
  load: string;
  /** Fonte que a energiza. */
  source: string;
  /** Nó do borne da carga que está no + dessa fonte. */
  plusNode: string;
  /** Nó do borne da carga que está no − dessa fonte (corrente drenada por um pino em LOW). */
  minusNode: string;
  currentMa: number;
}

interface PlcController {
  component: string;
  /** Behavior efetivo (CPU + módulos de expansão, endereços globais). */
  behavior: PlcRuntimeBehavior;
  system: PlcSystem;
  runtime: PlcRuntime;
  outputs: Record<string, boolean>;
  aout: Record<string, number>;
  /** Tempo virtual do próximo ciclo de varredura. */
  nextScanAt: number;
}

/** Como um pino de microcontrolador age na rede depois da última fatia de E/S. */
export type McuDrive = PinMode | 'pwm';

/** Situação de um microcontrolador para a UI (ver Simulation.mcuStatus). */
export interface McuStatus {
  /** Nome do firmware carregado (null = sem firmware). */
  firmware: string | null;
  /** Firmware inválido (mensagem). */
  error: string | null;
  running: boolean;
  /** Tempo do chip desde o último reset, em ms. */
  timeMs: number;
  /** Por borne: como o pino age e o duty médio (PWM). */
  pins: Record<string, { drive: McuDrive; duty: number }>;
}

/** Microcontrolador emulado de uma instância (behavior mcu). */
interface McuController {
  component: string;
  behavior: McuBehavior;
  /** null = sem firmware ou firmware inválido. */
  chip: Atmega328p | null;
  firmware: McuFirmware | null;
  firmwareError: string | null;
  /** Tempo virtual em que o chip saiu do reset (null = desligado ou em reset). */
  startedAt: number | null;
  nextIoAt: number;
  /** Por borne: como o pino age na rede. */
  drive: Map<string, McuDrive>;
  /** Por borne: duty médio (0..1) na janela de PWM. */
  duty: Map<string, number>;
  /** Por borne: atividade das últimas fatias (janela deslizante para detectar PWM). */
  window: Map<string, { high: number; edges: number }[]>;
  /** Texto transmitido pela serial ainda não lido pela UI (limitado). */
  serialOut: string;
  /** Bytes esperando para entrar na recepção da serial. */
  serialIn: number[];
}

/** Fatia de E/S dos microcontroladores (ms de tempo virtual): entradas amostradas no início de cada fatia. */
export const MCU_IO_QUANTUM_MS = 1;
/** Fatias na janela de detecção de PWM (bordas suficientes nela → pino em PWM, conta como ligado). */
const MCU_PWM_WINDOW = 20;
const MCU_PWM_MIN_EDGES = 4;
/** Máximo de texto serial guardado entre leituras. */
const MCU_SERIAL_MAX = 16 * 1024;

interface NetView {
  uf: UnionFind;
  labelsByNet: Map<string, Set<string>>;
  sources: SourceInfo[];
  analogSources: AnalogDriver[];
}

/** Quem impõe um sinal analógico num par [SIG, COM]: simulador de sensor ou saída AQ de CLP. */
interface AnalogDriver {
  component: string;
  sig: string;
  com: string;
  signal: 'voltage' | 'current';
  value: number;
}

/** Processo simulado ligado a uma instância, com o valor interno em precisão total. */
interface ProcessRunner {
  component: string;
  behavior: ProcessBehavior;
  value: number;
  /** first-order: fator de decaimento por subpasso, exp(−h/τ). */
  decay: number;
}

/**
 * Subpasso fixo de integração dos processos simulados (ms de tempo virtual). Os subpassos
 * caem numa grade absoluta (50, 100, 150 ms...), então advance(1000) e dez advance(100)
 * produzem exatamente o mesmo resultado.
 */
export const PROCESS_STEP_MS = 50;

/** Casas decimais do estado publicado de um processo (o valor interno mantém precisão total). */
const PROCESS_STATE_DECIMALS = 1000;

/** Faixa NAMUR NE43: corrente fora de 3,6–21 mA = falha de sinal (fio rompido/curto). */
const CURRENT_VALID_MIN = 3.6;
const CURRENT_VALID_MAX = 21;

const term = (component: string, terminal: string) => `${component}.${terminal}`;

/** Estado interno de um behavior timer (fora do snapshot; reiniciado com a simulação). */
interface TimerRecord {
  component: string;
  behavior: TimerBehavior;
  /** Início da contagem em tempo virtual (TON: condição subiu; TOF: condição caiu; TP: pulso). */
  startAt: number | null;
  /** TOF: saída ligada. */
  on: boolean;
  /** TP: condição na última avaliação (detecção de borda). */
  prevInput: boolean;
  /** TON com latch: já disparou (aguarda rearme). */
  fired: boolean;
  /** Próximo instante em que a saída muda sozinha (null = nada pendente). */
  deadline: number | null;
}

const UNIT_MS = { ms: 1, s: 1000, min: 60000 } as const;

/**
 * Simulação elétrica LÓGICA (não calcula corrente/impedância).
 * Modelo: bornes viram nós; fios, pontes e contatos fechados unem nós em redes (union-find).
 * Uma carga energiza quando um borne está na rede do + e o outro na rede do − da MESMA fonte.
 * Atualização síncrona das cargas, repetida até estabilizar (selo, intertravamento).
 */
export class Simulation {
  private readonly manifests = new Map<string, ComponentManifest>();
  private readonly states = new Map<string, Map<string, StateValue>>();
  private readonly listeners = new Set<(c: StateChange) => void>();
  private readonly opts: Required<SimulationOptions>;
  private potentials = new Map<string, string[]>();
  private last: SolveResult = { iterations: 0, stable: true, faults: [] };
  private readonly plcs = new Map<string, PlcController>();
  private readonly mcus = new Map<string, McuController>();
  /** Módulo de expansão → CPU. */
  private readonly moduleOf: Map<string, string>;
  private nets?: NetView;
  private now = 0;
  private readonly timers: TimerRecord[] = [];
  private readonly processes: ProcessRunner[] = [];
  private nextProcessAt = PROCESS_STEP_MS;

  constructor(
    private readonly registry: ComponentRegistry,
    readonly project: Project,
    options: SimulationOptions = {},
  ) {
    const issues = validateProject(project, registry);
    if (issues.length) throw new Error(`Projeto inválido:\n - ${issues.join('\n - ')}`);
    this.opts = { maxIterations: 50, autoSolve: true, ...options };
    const plcSystems = resolvePlcSystems(project, registry);
    this.moduleOf = plcSystems.moduleOf;
    for (const c of project.components) {
      const m = registry.get(c.type);
      this.manifests.set(c.id, m);
      const states = new Map<string, StateValue>((m.states ?? []).map((s) => [s.id, s.default]));
      for (const [sid, v] of Object.entries(c.states ?? {})) states.set(sid, v);
      this.states.set(c.id, states);
      for (const b of m.behaviors) {
        if (b.type === 'timer') this.timers.push({ component: c.id, behavior: b, startAt: null, on: false, prevInput: false, fired: false, deadline: null });
        if (b.type !== 'process') continue;
        const v = states.get(b.state);
        const value = Math.min(b.max, Math.max(b.min, typeof v === 'number' && Number.isFinite(v) ? v : b.min));
        states.set(b.state, roundProcess(value));
        const decay = b.model === 'first-order' ? Math.exp(-PROCESS_STEP_MS / ((b.timeConstantS ?? 1) * 1000)) : 1;
        this.processes.push({ component: c.id, behavior: b, value, decay });
      }
      const mcuDef = m.behaviors.find((b): b is McuBehavior => b.type === 'mcu');
      if (mcuDef) this.mcus.set(c.id, this.createMcu(c.id, mcuDef, c.firmware ?? null));
      const system = plcSystems.systems.get(c.id);
      if (system) {
        const plc = system.behavior;
        const space = addressSpaceOf(plc);
        let compiled;
        try {
          compiled = compileProgram(c.program ?? { language: plc.languages[0]!, rungs: [], source: '' } as PlcProgram, space);
        } catch (e) {
          throw new Error(`Programa do ${c.id}: ${(e as Error).message}`);
        }
        const runtime = new PlcRuntime(space, compiled);
        this.plcs.set(c.id, { component: c.id, behavior: plc, system, runtime, outputs: runtime.outputs(), aout: runtime.analogOutputs(), nextScanAt: plc.scanTimeMs });
      }
    }
    this.solve();
  }

  /* ------------------------------ tempo e CLPs ------------------------------ */

  /** Tempo virtual em ms. */
  get time(): number {
    return this.now;
  }

  /**
   * Avança o tempo virtual. Cada CLP ligado e em RUN executa um ciclo a cada scanTimeMs
   * (lê entradas da rede atual → programa → saídas) e o circuito é resolvido de novo.
   */
  advance(ms: number): SolveResult {
    if (!(ms >= 0)) throw new Error('advance(ms) exige ms >= 0');
    const target = this.now + ms;
    for (;;) {
      const timerAt = this.nextTimerDeadline();
      const active = [...this.plcs.values()].filter((p) => this.plcActive(p.component));
      const plcAt = active.length ? Math.min(...active.map((p) => p.nextScanAt)) : Infinity;
      const nextProcess = this.processes.length ? this.nextProcessAt : Infinity;
      const runningMcus = [...this.mcus.values()].filter((m) => m.startedAt !== null);
      const mcuAt = runningMcus.length ? Math.min(...runningMcus.map((m) => m.nextIoAt)) : Infinity;
      const nextAt = Math.min(timerAt, plcAt, nextProcess, mcuAt);
      if (nextAt > target) break;
      this.now = nextAt;
      // ordem fixa no mesmo instante (determinismo): processo (física) → temporizadores → varredura → microcontroladores
      let resolved = false;
      if (nextProcess === nextAt) {
        this.nextProcessAt = nextAt + PROCESS_STEP_MS;
        if (this.stepProcesses()) {
          this.solve();
          resolved = true;
        }
      }
      if (timerAt === nextAt && !resolved) this.solve();
      let changed = false;
      for (const p of plcAt === nextAt ? active.filter((x) => x.nextScanAt === nextAt && this.plcActive(x.component)) : []) {
        const { inputs, analog } = this.readPlcInputs(p);
        const out = p.runtime.scan(p.behavior.scanTimeMs, inputs, analog);
        if (Object.keys(out).some((q) => out[q] !== p.outputs[q])) changed = true;
        p.outputs = out;
        const aout = p.runtime.analogOutputs();
        if (Object.keys(aout).some((q) => aout[q] !== p.aout[q])) changed = true;
        p.aout = aout;
        p.nextScanAt = nextAt + p.behavior.scanTimeMs;
      }
      if (changed) this.solve();
      if (mcuAt === nextAt) {
        const due = runningMcus.filter((m) => m.nextIoAt === nextAt && m.startedAt !== null);
        let moved = false;
        for (const m of due) if (this.stepMcu(m)) moved = true;
        if (moved) this.solve();
        // entradas da próxima fatia: amostradas da rede já resolvida
        for (const m of due) if (m.startedAt !== null) this.applyMcuInputs(m);
      }
    }
    const counting = this.timers.some((t) => t.deadline !== null);
    this.now = target;
    // atualiza o tempo decorrido exibido (nenhuma saída muda: os vencimentos já foram tratados)
    if (counting) this.solve();
    // CLPs parados/desligados não acumulam atraso de varredura
    for (const p of this.plcs.values()) if (!this.plcActive(p.component)) p.nextScanAt = this.now + p.behavior.scanTimeMs;
    return this.last;
  }

  /** Menor vencimento pendente de temporizador (Infinity = nenhum). */
  private nextTimerDeadline(): number {
    let at = Infinity;
    for (const t of this.timers) if (t.deadline !== null && t.deadline > this.now && t.deadline < at) at = t.deadline;
    return at;
  }

  /**
   * Avalia um temporizador no instante atual: atualiza o registro interno e devolve a saída
   * e o tempo decorrido. A saída só muda pela condição (na hora) ou por vencimento (em advance).
   */
  private evalTimer(t: TimerRecord): { output: boolean | undefined; elapsed: number } {
    const b = t.behavior;
    const input = b.inputs.every((id) => this.getState(t.component, id) === true);
    const rawPreset = b.presetState !== undefined ? Number(this.getState(t.component, b.presetState)) * UNIT_MS[b.presetUnit ?? 's'] : b.presetMs!;
    const preset = Number.isFinite(rawPreset) && rawPreset > 0 ? rawPreset : 0;
    const now = this.now;
    let output: boolean | undefined;
    if (b.mode === 'on-delay') {
      if (!input) {
        t.startAt = null;
        t.fired = false;
      } else {
        // latch rearmado pelo usuário com a condição ainda presente: conta de novo
        if (b.latch && t.fired && this.getState(t.component, b.output) !== true) {
          t.fired = false;
          t.startAt = null;
        }
        if (t.startAt === null && !t.fired) t.startAt = now;
      }
      const done = t.startAt !== null && now >= t.startAt + preset;
      if (b.latch) {
        if (done && !t.fired) {
          t.fired = true;
          output = true; // só liga; o rearme é manual
        }
      } else output = done;
      t.deadline = t.startAt !== null && !done ? t.startAt + preset : null;
    } else if (b.mode === 'off-delay') {
      if (input) {
        t.startAt = null;
        t.on = true;
      } else if (t.on) {
        if (t.startAt === null) t.startAt = now;
        if (now >= t.startAt + preset) t.on = false;
      }
      output = t.on;
      t.deadline = t.on && t.startAt !== null ? t.startAt + preset : null;
    } else if (b.mode === 'cycle') {
      // pisca-pisca: ligado por preset, desligado por preset, começando ligado; vencimentos a cada meio período
      if (!input || preset <= 0) {
        t.startAt = null;
        output = input;
        t.deadline = null;
      } else {
        if (t.startAt === null) t.startAt = now;
        const halves = Math.floor((now - t.startAt) / preset);
        output = halves % 2 === 0;
        t.deadline = t.startAt + (halves + 1) * preset;
      }
    } else {
      if (input && !t.prevInput && t.startAt === null) t.startAt = now;
      t.prevInput = input;
      if (t.startAt !== null && now >= t.startAt + preset && !input) t.startAt = null;
      output = t.startAt !== null && now < t.startAt + preset;
      t.deadline = output ? t.startAt! + preset : null;
    }
    const since = t.startAt === null ? 0 : now - t.startAt;
    const elapsed =
      t.startAt === null ? (b.latch && t.fired ? preset : 0) : b.mode === 'cycle' && preset > 0 ? Math.round(since % preset) : Math.min(preset, Math.round(since));
    return { output, elapsed };
  }

  /**
   * Um subpasso de PROCESS_STEP_MS em cada processo simulado. Entradas lidas no início do
   * subpasso (constantes por partes): integrador por Euler (exato para entrada constante) e
   * 1ª ordem pela solução exata x ← alvo + (x − alvo)·e^(−h/τ), estável para qualquer τ.
   * Retorna true se algum estado publicado mudou.
   */
  private stepProcesses(): boolean {
    let changed = false;
    for (const p of this.processes) {
      const b = p.behavior;
      let drive = 0;
      for (const inp of b.inputs) drive += inp.gain * this.inputFraction(p.component, inp);
      let x: number;
      if (b.model === 'integrator') x = p.value + (drive * PROCESS_STEP_MS) / 1000;
      else {
        const target = (b.base ?? b.min) + drive;
        x = target + (p.value - target) * p.decay;
      }
      p.value = Math.min(b.max, Math.max(b.min, x));
      const published = roundProcess(p.value);
      if (!Object.is(published, this.getState(p.component, b.state))) {
        this.write(p.component, b.state, published, 'engine');
        changed = true;
      }
    }
    return changed;
  }

  /** Fração de acionamento (0..1) de uma entrada de processo. */
  private inputFraction(component: string, inp: ProcessBehavior['inputs'][number]): number {
    if (inp.state === undefined) return 1;
    const v = this.getState(component, inp.state);
    if (typeof v === 'boolean') return v ? 1 : 0;
    const ctl = this.getStateDef(component, inp.state)?.control;
    const lo = inp.min ?? ctl?.min ?? 0;
    const hi = inp.max ?? ctl?.max ?? 1;
    if (!Number.isFinite(v) || hi === lo) return 0;
    return Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  }

  /** Troca o programa de um CLP (compila; lança PlcCompileError se inválido). */
  setProgram(component: string, program: PlcProgram): void {
    const p = this.plcs.get(component);
    if (!p) throw new Error(`${component} não é um controlador`);
    const lang = program.language;
    if (!p.behavior.languages.includes(lang)) throw new Error(`${component} não aceita a linguagem "${lang}"`);
    p.runtime.load(compileProgram(program, p.runtime.space));
    const inst = this.project.components.find((c) => c.id === component);
    if (inst) inst.program = structuredClone(program);
  }

  /** Imagem de memória do CLP: bits I/Q/M/T, analógicas e temporizadores. */
  plcMemory(component: string): PlcMemorySnapshot {
    const p = this.plcs.get(component);
    if (!p) throw new Error(`${component} não é um controlador`);
    return p.runtime.snapshot();
  }

  plcComponents(): string[] {
    return [...this.plcs.keys()];
  }

  /** Sistema do CLP: pontos físicos (CPU e módulos) e módulos acoplados. */
  plcSystem(component: string): PlcSystem {
    const p = this.plcs.get(component);
    if (!p) throw new Error(`${component} não é um controlador`);
    return p.system;
  }

  /** Behavior plc-runtime efetivo de um controlador (CPU + módulos; I/O, mapa Modbus...). */
  plcBehavior(component: string): PlcRuntimeBehavior {
    const p = this.plcs.get(component);
    if (!p) throw new Error(`${component} não é um controlador`);
    return p.behavior;
  }

  /**
   * Escrita externa (Modbus, IHM) em memória M ou word MW do CLP.
   * Vale a partir do próximo ciclo de varredura. CLP sem alimentação: recusado.
   */
  plcWrite(component: string, address: string, value: boolean | number): void {
    const p = this.plcs.get(component);
    if (!p) throw new Error(`${component} não é um controlador`);
    if (this.getState(component, p.behavior.poweredState) !== true) throw new Error(`${component} sem alimentação`);
    p.runtime.writeExternal(address, value);
    this.listeners.forEach((l) => l({ component, state: `@${address}`, value, previous: value, source: 'external' }));
  }

  /* ------------------------------ microcontroladores ------------------------------ */

  private createMcu(component: string, behavior: McuBehavior, firmware: McuFirmware | null): McuController {
    let chip: Atmega328p | null = null;
    let firmwareError: string | null = null;
    if (firmware) {
      try {
        chip = new Atmega328p(firmware.hex, behavior.clockHz);
      } catch (e) {
        firmwareError = (e as Error).message;
      }
    }
    return {
      component,
      behavior,
      chip,
      firmware,
      firmwareError,
      startedAt: null,
      nextIoAt: Infinity,
      drive: new Map(),
      duty: new Map(),
      window: new Map(),
      serialOut: '',
      serialIn: [],
    };
  }

  /** Microcontrolador alimentado, fora de reset e com firmware válido. */
  private mcuShouldRun(m: McuController): boolean {
    const b = m.behavior;
    return !!m.chip && this.getState(m.component, b.poweredState) === true && (b.resetState === undefined || this.getState(m.component, b.resetState) !== true);
  }

  /**
   * Executa a fatia de E/S que termina agora: roda o chip até o instante atual, coleta a serial
   * e atualiza como cada pino age na rede. Retorna true se algum pino mudou (precisa resolver).
   */
  private stepMcu(m: McuController): boolean {
    const chip = m.chip!;
    const target = Math.round(((this.now - m.startedAt!) * m.behavior.clockHz) / 1000);
    const sliceStart = chip.cycles;
    chip.runUntilCycles(target);
    const span = Math.max(1, chip.cycles - sliceStart);
    const out = chip.readSerial();
    if (out.length) {
      let text = '';
      for (const b of out) text += String.fromCharCode(b);
      m.serialOut = (m.serialOut + text).slice(-MCU_SERIAL_MAX);
    }
    if (m.serialIn.length) m.serialIn.splice(0, chip.writeSerial(m.serialIn));
    let changed = false;
    for (const p of m.behavior.pins) {
      const act = chip.takeActivity(p);
      const win = m.window.get(p.terminal) ?? [];
      win.push({ high: act.duty * span, edges: act.edges });
      if (win.length > MCU_PWM_WINDOW) win.shift();
      m.window.set(p.terminal, win);
      const edges = win.reduce((a, w) => a + w.edges, 0);
      const mode = chip.pinMode(p);
      const output = mode === 'output-high' || mode === 'output-low';
      const pwm = output && edges >= MCU_PWM_MIN_EDGES;
      const duty = pwm ? win.reduce((a, w) => a + w.high, 0) / (span * win.length) : mode === 'output-high' ? 1 : 0;
      m.duty.set(p.terminal, Math.round(duty * 1000) / 1000);
      const drive: McuDrive = pwm ? 'pwm' : mode;
      if (m.drive.get(p.terminal) !== drive) {
        m.drive.set(p.terminal, drive);
        changed = true;
      }
    }
    m.nextIoAt = this.now + MCU_IO_QUANTUM_MS;
    return changed;
  }

  /** Amostra as entradas digitais e analógicas da rede atual para a próxima fatia. */
  private applyMcuInputs(m: McuController): void {
    const chip = m.chip;
    if (!chip || !this.nets) return;
    for (const r of this.mcuPinLevels(m, this.nets)) {
      chip.setPinInput(r.pin, r.value);
      if (r.pin.adc !== undefined) chip.setAnalogVoltage(r.pin.adc, r.volts);
    }
  }

  /**
   * Leitura de cada pino a partir da rede: nível lógico (com pull-up), tensão para o ADC,
   * sobretensão e pino flutuante. A referência é o borne negativo de alimentação da placa.
   */
  private mcuPinLevels(m: McuController, nets: NetView) {
    const b = m.behavior;
    const gnd = nets.uf.find(term(m.component, b.supply.negative));
    const refSources = nets.sources.filter((s) => s.kind === 'dc' && nets.labelsByNet.get(gnd)?.has(`${s.key}-`));
    const wired = new Set(this.project.wires.flatMap((w) => [term(w.from.component, w.from.terminal), term(w.to.component, w.to.terminal)]));
    return b.pins.map((pin) => {
      const node = term(m.component, pin.terminal);
      const net = nets.uf.find(node);
      const labels = nets.labelsByNet.get(net);
      const present = labels ? refSources.filter((s) => labels.has(`${s.key}+`)) : [];
      const over = present.filter((s) => s.voltage > b.supply.voltage);
      const grounded = net === gnd || (labels ? refSources.some((s) => labels.has(`${s.key}-`)) : false);
      const drive = m.drive.get(pin.terminal) ?? 'input';
      const analog = pin.adc === undefined ? null : this.analogAt(nets, node, gnd, 'voltage');
      /** null = pino solto (o chip aplica o pull-up interno, se ligado). */
      let value: boolean | null;
      let volts: number;
      let floating = false;
      if (over.length) {
        value = false;
        volts = 0;
      } else if (present.length) {
        value = true;
        volts = Math.min(b.supply.voltage, ...present.map((s) => s.voltage));
      } else if (grounded) {
        value = false;
        volts = 0;
      } else if (analog !== null) {
        volts = Math.max(0, analog);
        value = volts >= b.supply.voltage * 0.6;
      } else {
        value = null;
        volts = drive === 'input-pullup' ? b.supply.voltage : 0;
        floating = drive === 'input' && wired.has(node);
      }
      return { pin, value, volts, over, analogOver: analog !== null && analog > b.supply.voltage, floating, drive };
    });
  }

  /** Microcontroladores do projeto. */
  mcuComponents(): string[] {
    return [...this.mcus.keys()];
  }

  /** Situação de um microcontrolador para a UI. */
  mcuStatus(component: string): McuStatus {
    const m = this.mcus.get(component);
    if (!m) throw new Error(`${component} não é um microcontrolador`);
    const pins: Record<string, { drive: McuDrive; duty: number }> = {};
    for (const p of m.behavior.pins) pins[p.terminal] = { drive: m.drive.get(p.terminal) ?? 'input', duty: m.duty.get(p.terminal) ?? 0 };
    return {
      firmware: m.firmware?.name ?? null,
      error: m.firmwareError,
      running: m.startedAt !== null,
      timeMs: m.chip && m.startedAt !== null ? m.chip.timeMs : 0,
      pins,
    };
  }

  /** Texto que o firmware enviou pela serial desde a última chamada (esvazia o buffer). */
  mcuSerialTake(component: string): string {
    const m = this.mcus.get(component);
    if (!m) throw new Error(`${component} não é um microcontrolador`);
    const out = m.serialOut;
    m.serialOut = '';
    return out;
  }

  /** Envia texto para a serial do microcontrolador (entregue byte a byte nas próximas fatias). */
  mcuSerialWrite(component: string, text: string): void {
    const m = this.mcus.get(component);
    if (!m) throw new Error(`${component} não é um microcontrolador`);
    for (const ch of text) m.serialIn.push(ch.charCodeAt(0) & 0xff);
  }

  /**
   * Troca o firmware (null = sem firmware). HEX inválido lança HexError e não muda nada.
   * O chip reinicia: equivale a gravar e dar reset na placa.
   */
  setFirmware(component: string, firmware: McuFirmware | null): SolveResult {
    const m = this.mcus.get(component);
    if (!m) throw new Error(`${component} não é um microcontrolador`);
    const chip = firmware ? new Atmega328p(firmware.hex, m.behavior.clockHz) : null;
    m.chip = chip;
    m.firmware = firmware;
    m.firmwareError = null;
    this.stopMcu(m);
    return this.solve();
  }

  /** Desliga/reinicia: pinos em alta impedância, chip em reset. */
  private stopMcu(m: McuController): void {
    m.startedAt = null;
    m.nextIoAt = Infinity;
    m.drive.clear();
    m.duty.clear();
    m.window.clear();
    m.serialIn = [];
    m.chip?.reset();
  }

  private plcActive(component: string): boolean {
    const p = this.plcs.get(component)!;
    return this.getState(component, p.behavior.poweredState) === true && this.getState(component, p.behavior.runState) === true;
  }

  private readPlcInputs(p: PlcController): { inputs: Record<string, boolean>; analog: Record<string, number | null> } {
    const nets = this.nets!;
    const mNet = nets.uf.find(term(p.component, p.behavior.supply.negative));
    const inputs: Record<string, boolean> = {};
    for (const r of this.digitalInputLevels(p, nets)) inputs[r.address] = r.value;
    const analog: Record<string, number | null> = {};
    for (const ai of p.system.analogInputs) {
      const v = this.analogAt(nets, term(ai.component, ai.terminal), mNet, ai.signal);
      analog[ai.address] = v === null ? null : Math.max(ai.min, Math.min(ai.max, v));
    }
    return { inputs, analog };
  }

  /**
   * Nível de cada entrada digital: 1 com o + de uma fonte CC cujo 0 V é a referência (M) do CLP.
   * Com `inputVoltage` declarado, o + de uma fonte de tensão maior é sobretensão: a entrada lê 0
   * e `over` traz a fonte responsável (vira a falha input-overvoltage).
   */
  private digitalInputLevels(p: PlcController, nets: NetView): { address: string; component: string; terminal: string; nominal?: number; value: boolean; over: SourceInfo[] }[] {
    const mNet = nets.uf.find(term(p.component, p.behavior.supply.negative));
    const refSources = nets.sources.filter((s) => s.kind === 'dc' && nets.labelsByNet.get(mNet)?.has(`${s.key}-`));
    return p.system.digitalInputs.map((di) => {
      const labels = nets.labelsByNet.get(nets.uf.find(term(di.component, di.terminal)));
      const present = labels ? refSources.filter((s) => labels.has(`${s.key}+`)) : [];
      const over = di.inputVoltage === undefined ? [] : present.filter((s) => s.voltage > di.inputVoltage!);
      return {
        address: di.address,
        component: di.component,
        terminal: di.terminal,
        ...(di.inputVoltage === undefined ? {} : { nominal: di.inputVoltage }),
        value: present.length > 0 && over.length === 0,
        over,
      };
    });
  }

  /**
   * Valor analógico num borne de leitura: exige exatamente um driver cujo SIG está na rede
   * do borne e cujo COM está na rede de referência, mesmo tipo de sinal e rede sem potencial
   * de fonte. Corrente fora de 3,6–21 mA = falha (null).
   */
  private analogAt(nets: NetView, sigNode: string, refNet: string, signal: 'voltage' | 'current'): number | null {
    const net = nets.uf.find(sigNode);
    const candidates = nets.analogSources.filter((a) => nets.uf.find(term(a.component, a.sig)) === net);
    const src = candidates[0];
    if (candidates.length !== 1 || !src || src.signal !== signal) return null;
    if (nets.uf.find(term(src.component, src.com)) !== refNet || nets.labelsByNet.get(net)?.size) return null;
    if (signal === 'current' && (src.value < CURRENT_VALID_MIN || src.value > CURRENT_VALID_MAX)) return null;
    return src.value;
  }

  /* ------------------------------ estado ------------------------------ */

  getState(component: string, state: string): StateValue {
    const v = this.states.get(component)?.get(state);
    if (v === undefined) throw new Error(`Estado inexistente: ${component}.${state}`);
    return v;
  }

  getStateDef(component: string, state: string): StateDef | undefined {
    return this.manifests.get(component)?.states?.find((s) => s.id === state);
  }

  /** Muda um estado controlável (botão, chave, slider). Estados calculados pela engine são recusados. */
  setState(component: string, state: string, value: StateValue): SolveResult {
    const def = this.getStateDef(component, state);
    if (!def) throw new Error(`Estado inexistente: ${component}.${state}`);
    if (!def.control) throw new Error(`Estado ${component}.${state} é somente leitura`);
    if (typeof value !== def.type) throw new Error(`Estado ${component}.${state} espera ${def.type}`);
    let v = value;
    if (def.type === 'number' && typeof v === 'number') {
      if (def.control.min !== undefined) v = Math.max(def.control.min, v);
      if (def.control.max !== undefined) v = Math.min(def.control.max, v);
      if (def.control.kind === 'selector' && !def.control.options?.some((o) => o.value === v)) {
        throw new Error(`Posição ${v} inválida para ${component}.${state}`);
      }
    }
    this.write(component, state, v, 'external');
    // slider na variável de um processo (ex.: nível da caixa): a integração continua do novo valor
    for (const p of this.processes) if (p.component === component && p.behavior.state === state) p.value = Math.min(p.behavior.max, Math.max(p.behavior.min, v as number));
    return this.opts.autoSolve ? this.solve() : this.last;
  }

  /** Snapshot serializável de todos os estados: { K1: { energized: true }, ... }. */
  snapshot(): Record<string, Record<string, StateValue>> {
    const out: Record<string, Record<string, StateValue>> = {};
    for (const [c, m] of this.states) out[c] = Object.fromEntries(m);
    return out;
  }

  onChange(listener: (c: StateChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Potenciais presentes num borne após a última solução, ex.: ["G1:L+"]. Útil para colorir fios. */
  potentialsAt(component: string, terminal: string): string[] {
    return this.potentials.get(term(component, terminal)) ?? [];
  }

  /** Todos os potenciais por borne ("K1.A1" → ["G1+"]), para a UI colorir bornes e fios. */
  allPotentials(): Record<string, string[]> {
    return Object.fromEntries(this.potentials);
  }

  get lastResult(): SolveResult {
    return this.last;
  }

  /* ------------------------------ solver ------------------------------ */

  solve(): SolveResult {
    const seen = new Set<string>();
    let faults: Fault[] = [];
    let iterations = 0;
    let stable = false;

    while (iterations < this.opts.maxIterations) {
      iterations++;
      const { uf, sources, analogSources } = this.buildNets();
      faults = [];

      // rótulos de potencial por rede
      const labelsByNet = new Map<string, Set<string>>();
      const labelInfo = new Map<string, PotentialLabel>();
      for (const s of sources) {
        for (const l of s.labels) {
          labelInfo.set(l.label, l);
          const r = uf.find(term(s.component, l.terminal));
          if (!labelsByNet.has(r)) labelsByNet.set(r, new Set());
          labelsByNet.get(r)!.add(l.label);
        }
      }

      // curto: potenciais de classes diferentes na mesma rede (+24 com 0 V, L1 com L2, 24 V com L1...)
      const shorted = new Set<string>();
      for (const labels of labelsByNet.values()) {
        const infos = [...labels].map((l) => labelInfo.get(l)!);
        const classes = new Set(infos.map((i) => i.cls));
        if (classes.size < 2) continue;
        const involved = [...new Set(infos.map((i) => i.source))].sort();
        involved.forEach((k) => shorted.add(k));
        faults.push({
          kind: 'short-circuit',
          message: `Curto-circuito: ${[...labels].sort().join(' ↔ ')}`,
          components: [...new Set(infos.map((i) => i.component))].sort(),
        });
      }

      this.nets = { uf, labelsByNet, sources, analogSources };
      const netLabels = (component: string, terminal: string) =>
        labelsByNet.get(uf.find(term(component, terminal))) ?? new Set<string>();

      const updates: [string, string, StateValue][] = [];
      const propose = (cid: string, state: string, value: StateValue) => {
        if (!Object.is(this.getState(cid, state), value)) updates.push([cid, state, value]);
      };

      const draws: Draw[] = [];
      for (const [cid, m] of this.manifests) {
        for (const b of m.behaviors) {
          if (b.type === 'load') {
            const pa = netLabels(cid, b.terminals[0]);
            const pb = netLabels(cid, b.terminals[1]);
            let energized = false;
            for (const s of sources) {
              if (s.kind !== 'dc' || shorted.has(s.key)) continue;
              const plus = `${s.key}+`;
              const minus = `${s.key}-`;
              const direct = pa.has(plus) && pb.has(minus);
              const reversed = pb.has(plus) && pa.has(minus);
              if (!direct && !reversed) continue;
              if (b.ratedVoltage !== undefined && b.ratedVoltage !== s.voltage) {
                faults.push({
                  kind: 'voltage-mismatch',
                  message: `${cid}: carga de ${b.ratedVoltage} V ligada em fonte de ${s.voltage} V (${s.component})`,
                  components: [cid, s.component],
                });
                continue;
              }
              if (b.polarized && !direct) {
                faults.push({
                  kind: 'reverse-polarity',
                  message: `${cid}: polaridade invertida — + de ${s.component} em ${b.terminals[1]} e − em ${b.terminals[0]}; não conduz (o + vai em ${b.terminals[0]})`,
                  components: [cid, s.component],
                });
                continue;
              }
              energized = true;
              const currentMa = b.currentState === undefined ? b.currentMa : Number(this.getState(cid, b.currentState)) * 1000;
              if (currentMa !== undefined && currentMa > 0) {
                draws.push({ component: cid, load: `${cid}:${b.state}`, source: s.key, plusNode: term(cid, b.terminals[direct ? 0 : 1]), minusNode: term(cid, b.terminals[direct ? 1 : 0]), currentMa });
              }
            }
            propose(cid, b.state, energized);
          } else if (b.type === 'three-phase-load') {
            let running = false;
            let reverse = false;
            for (const s of sources) {
              if (s.kind !== 'three-phase' || shorted.has(s.key)) continue;
              const idx = b.terminals.map((t) => {
                const found = [...netLabels(cid, t)].map((l) => labelInfo.get(l)!).find((i) => i.source === s.key);
                return found ? found.phaseIndex! : -1;
              });
              if (idx.some((i) => i < 0) || new Set(idx).size !== 3) continue;
              running = true;
              // sequência direta: U→V→W segue L1→L2→L3 (rotação cíclica)
              reverse = !((idx[1]! - idx[0]! + 3) % 3 === 1 && (idx[2]! - idx[1]! + 3) % 3 === 1);
            }
            propose(cid, b.state, running);
            if (b.reverseState) propose(cid, b.reverseState, running && reverse);
          } else if (b.type === 'plc-runtime') {
            const pa = netLabels(cid, b.supply.positive);
            const pb = netLabels(cid, b.supply.negative);
            let powered = false;
            for (const s of sources) {
              if (s.kind !== 'dc' || shorted.has(s.key) || !(pa.has(`${s.key}+`) && pb.has(`${s.key}-`))) continue;
              if (s.voltage !== b.supply.voltage) {
                faults.push({
                  kind: 'voltage-mismatch',
                  message: `${cid}: CLP de ${b.supply.voltage} V ligado em fonte de ${s.voltage} V (${s.component})`,
                  components: [cid, s.component],
                });
                continue;
              }
              powered = true;
            }
            propose(cid, b.poweredState, powered);
          } else if (b.type === 'mcu') {
            const pa = netLabels(cid, b.supply.positive);
            const pb = netLabels(cid, b.supply.negative);
            let powered = false;
            for (const s of sources) {
              if (s.kind !== 'dc' || shorted.has(s.key) || !(pa.has(`${s.key}+`) && pb.has(`${s.key}-`))) continue;
              if (s.voltage !== b.supply.voltage) {
                faults.push({
                  kind: 'voltage-mismatch',
                  message: `${cid}: placa de ${b.supply.voltage} V ligada em fonte de ${s.voltage} V (${s.component})`,
                  components: [cid, s.component],
                });
                continue;
              }
              powered = true;
            }
            propose(cid, b.poweredState, powered);
            const mc = this.mcus.get(cid)!;
            for (const pin of b.pins) {
              if (!pin.levelState) continue;
              const d = mc.startedAt !== null ? mc.drive.get(pin.terminal) : undefined;
              propose(cid, pin.levelState, d === 'output-high' || (d === 'pwm' && (mc.duty.get(pin.terminal) ?? 0) > 0));
            }
          } else if (b.type === 'plc-expansion') {
            // alimentado pelo barramento: acoplado a uma CPU alimentada
            const cpu = this.moduleOf.get(cid);
            const p = cpu ? this.plcs.get(cpu) : undefined;
            propose(cid, b.poweredState, !!p && this.getState(cpu!, p.behavior.poweredState) === true);
          } else if (b.type === 'timer') {
            const t = this.timers.find((x) => x.component === cid && x.behavior === b)!;
            const r = this.evalTimer(t);
            if (r.output !== undefined) propose(cid, b.output, r.output);
            if (b.elapsed) propose(cid, b.elapsed, r.elapsed);
          } else if (b.type === 'threshold') {
            const x = this.getState(cid, b.input) as number;
            const at = typeof b.at === 'number' ? b.at : (this.getState(cid, b.at) as number);
            const h = b.hysteresis ?? 0;
            const on = this.getState(cid, b.state) === true;
            let next = false;
            if (Number.isFinite(x) && Number.isFinite(at)) {
              const lim = on ? at - h : at;
              next = b.mode === 'below' ? x <= (on ? at + h : at) : b.mode === 'above' ? x >= lim : x > lim;
            }
            propose(cid, b.state, next);
          } else if (b.type === 'flow-sink') {
            propose(cid, b.state, this.hasFlow(uf, term(cid, b.terminal)));
          } else if (b.type === 'analog-meter') {
            const v = this.analogAt(this.nets, term(cid, b.terminals[0]), uf.find(term(cid, b.terminals[1])), b.signal);
            propose(cid, b.state, v === null ? Number.NaN : Math.round(v * 1000) / 1000);
          }
        }
      }

      // sensores de corrente: dependem de todas as cargas, por isso depois do laço
      for (const [cid, m] of this.manifests) {
        for (const b of m.behaviors) {
          if (b.type !== 'current-sensor') continue;
          const ma = Math.max(...b.paths.map((path) => this.currentThrough(sources, draws, cid, path)));
          propose(cid, b.state, Math.round(ma) / 1000);
        }
      }

      // entradas digitais com tensão nominal declarada: sobretensão
      for (const p of this.plcs.values()) {
        for (const r of this.digitalInputLevels(p, this.nets)) {
          for (const s of r.over) {
            const where = r.component === p.component ? `${p.component}` : `${r.component} (módulo de ${p.component})`;
            faults.push({
              kind: 'input-overvoltage',
              message: `${where}: entrada ${r.address} (${r.terminal}) de ${r.nominal} V recebendo ${s.voltage} V de ${s.component} — sobretensão; a entrada lê 0`,
              components: [...new Set([r.component, p.component, s.component])],
            });
          }
        }
      }

      for (const mc of this.mcus.values()) {
        if (mc.firmwareError) {
          faults.push({ kind: 'firmware', message: `${mc.component}: firmware inválido — ${mc.firmwareError}`, components: [mc.component] });
        }
        if (this.getState(mc.component, mc.behavior.poweredState) !== true) continue;
        for (const r of this.mcuPinLevels(mc, this.nets)) {
          const output = r.drive === 'output-high' || r.drive === 'output-low' || r.drive === 'pwm';
          if (output && mc.startedAt !== null) continue; // pino em saída: conflito aparece como curto
          for (const s of r.over) {
            faults.push({
              kind: 'input-overvoltage',
              message: `${mc.component}: pino ${r.pin.terminal} de ${mc.behavior.supply.voltage} V recebendo ${s.voltage} V de ${s.component} — sobretensão (no real queima o pino); lê 0`,
              components: [mc.component, s.component],
            });
          }
          if (r.analogOver) {
            faults.push({
              kind: 'input-overvoltage',
              message: `${mc.component}: entrada analógica ${r.pin.terminal} acima de ${mc.behavior.supply.voltage} V — o ADC satura em 1023`,
              components: [mc.component],
            });
          }
          if (r.floating && mc.startedAt !== null) {
            faults.push({
              kind: 'floating-input',
              message: `${mc.component}: pino ${r.pin.terminal} flutuando (entrada sem pull-up e sem nível na rede) — lê 0; use INPUT_PULLUP ou um resistor de pull-down/pull-up`,
              components: [mc.component],
            });
          }
        }
      }

      faults.push(...this.overloadFaults(sources, draws));

      // potenciais por borne para a UI
      this.potentials = new Map();
      for (const [cid, m] of this.manifests) {
        for (const t of m.terminals) {
          const p = netLabels(cid, t.id);
          if (p.size) this.potentials.set(term(cid, t.id), [...p].sort());
        }
      }

      if (updates.length === 0) {
        stable = true;
        break;
      }
      const signature = JSON.stringify(this.snapshot());
      if (seen.has(signature)) {
        faults.push({
          kind: 'oscillation',
          message: `Circuito oscilante (${updates.map(([c, s]) => `${c}.${s}`).join(', ')}) — ex.: bobina alimentada pelo próprio contato NF`,
          components: [...new Set(updates.map(([c]) => c))],
        });
        break;
      }
      seen.add(signature);
      for (const [c, s, v] of updates) this.write(c, s, v, 'engine');
    }

    if (!stable && !faults.some((f) => f.kind === 'oscillation')) {
      faults.push({ kind: 'oscillation', message: `Sem convergência em ${iterations} iterações`, components: [] });
    }
    for (const p of this.plcs.values()) {
      if (this.getState(p.component, p.behavior.poweredState) !== true && p.runtime.snapshot().scans > 0) {
        p.runtime.reset(); // perda de alimentação: partida a frio (memória não retentiva)
        p.outputs = p.runtime.outputs();
        p.aout = p.runtime.analogOutputs();
      }
    }
    for (const m of this.mcus.values()) {
      const run = this.mcuShouldRun(m);
      if (run && m.startedAt === null) {
        // partida a frio: o chip começa do zero agora; entradas amostradas da rede atual
        m.chip!.reset();
        m.startedAt = this.now;
        m.nextIoAt = this.now + MCU_IO_QUANTUM_MS;
        this.applyMcuInputs(m);
      } else if (!run && m.startedAt !== null) {
        this.stopMcu(m);
        // pinos voltaram a alta impedância: resolve de novo para a rede refletir. Um curto feito
        // por um pino derruba a fonte e reinicia a placa; o aviso de curto continua visível.
        const shorts = faults.filter((f) => f.kind === 'short-circuit');
        const again = this.solve();
        this.last = { ...again, faults: dedupe([...shorts, ...again.faults]) };
        return this.last;
      }
    }
    this.last = { iterations, stable, faults: dedupe(faults) };
    return this.last;
  }

  /**
   * Corrente (mA) que passa por um caminho interno de um sensor: soma das cargas que perdem a
   * ligação com a fonte quando esse caminho é aberto. Ramos em paralelo ao caminho não contam.
   */
  private currentThrough(sources: SourceInfo[], draws: Draw[], component: string, path: readonly string[]): number {
    if (!draws.length) return 0;
    const { uf } = this.buildNets(true, { component, path });
    const counted = new Set<string>();
    let total = 0;
    for (const d of draws) {
      const s = sources.find((x) => x.key === d.source)!;
      const [plus, minus] = s.labels;
      const fed = uf.find(d.plusNode) === uf.find(term(s.component, plus!.terminal)) && uf.find(d.minusNode) === uf.find(term(s.component, minus!.terminal));
      if (fed || counted.has(d.load)) continue;
      counted.add(d.load);
      total += d.currentMa;
    }
    return total;
  }

  /** Há uma saída de fluido ativa na mesma ligação deste borne? */
  private hasFlow(uf: UnionFind, node: string): boolean {
    const net = uf.find(node);
    for (const [cid, m] of this.manifests) {
      for (const b of m.behaviors) {
        if (b.type === 'flow-source' && uf.find(term(cid, b.terminal)) === net && this.getState(cid, b.activeState) === true) return true;
      }
    }
    return false;
  }

  /**
   * Orçamento de corrente declarativo (a corrente real não é calculada):
   * - fonte: soma de `currentMa` das cargas que ela energiza (+ e − dela na carga);
   * - saída digital ligada de CLP/módulo: soma das cargas energizadas cujo borne + está na rede
   *   da saída, montada sem as ligações internas das saídas (o que vem do L+ direto não conta).
   * Passou do limite → falha `overload`. Só aviso: nenhum estado muda.
   */
  private overloadFaults(sources: SourceInfo[], draws: Draw[]): Fault[] {
    const faults: Fault[] = [];
    if (!draws.length) return faults;
    const report = (owner: string, what: string, limit: number, list: Draw[], extra: string[]) => {
      const total = list.reduce((a, d) => a + d.currentMa, 0);
      if (!(total > limit)) return;
      // mensagem curta: até 6 cargas nomeadas (a lista completa vai em components)
      const named = list.slice(0, 6).map((d) => `${d.component} ${fmtMa(d.currentMa)}`);
      const parts = list.length > 6 ? `${named.join(', ')} e mais ${list.length - 6}` : named.join(', ');
      faults.push({
        kind: 'overload',
        message: `${owner}: sobrecarga em ${what} — ${fmtMa(total)} declarados (${parts}), limite ${fmtMa(limit)}`,
        components: [...new Set([...extra, ...list.map((d) => d.component)])],
      });
    };
    for (const s of sources) {
      if (s.maxCurrentMa === undefined) continue;
      report(s.component, 'fonte', s.maxCurrentMa, draws.filter((d) => d.source === s.key), [s.component]);
    }
    const pinLimited = [...this.mcus.values()].flatMap((m) =>
      m.startedAt !== null && m.behavior.pinMaxCurrentMa !== undefined
        ? m.behavior.pins.flatMap((pin) => {
            const d = m.drive.get(pin.terminal);
            return d === 'output-high' || d === 'pwm' || d === 'output-low' ? [{ m, pin, sink: d === 'output-low' }] : [];
          })
        : [],
    );
    if (pinLimited.length) {
      const { uf } = this.buildNets(false);
      for (const { m, pin, sink } of pinLimited) {
        const net = uf.find(term(m.component, pin.terminal));
        const seen = new Set<string>();
        const list = draws.filter((d) => {
          const ok = uf.find(sink ? d.minusNode : d.plusNode) === net && !seen.has(d.load);
          if (ok) seen.add(d.load);
          return ok;
        });
        report(m.component, `pino ${pin.terminal} (${sink ? 'LOW, drenando' : 'HIGH, fornecendo'})`, m.behavior.pinMaxCurrentMa!, list, [m.component]);
      }
    }
    const limited = [...this.plcs.values()].flatMap((p) =>
      this.plcActive(p.component) ? p.system.digitalOutputs.filter((q) => q.maxCurrentMa !== undefined && p.outputs[q.address]).map((q) => ({ p, q })) : [],
    );
    if (!limited.length) return faults;
    const { uf } = this.buildNets(false);
    for (const { p, q } of limited) {
      const net = uf.find(term(q.component, q.terminal));
      // uma carga ligada a duas fontes conta uma vez por saída
      const seen = new Set<string>();
      const list = draws.filter((d) => {
        const ok = uf.find(d.plusNode) === net && !seen.has(d.load);
        if (ok) seen.add(d.load);
        return ok;
      });
      const owner = q.component === p.component ? p.component : `${q.component} (módulo de ${p.component})`;
      report(owner, `saída ${q.address} (${q.terminal})`, q.maxCurrentMa!, list, [q.component, p.component]);
    }
    return faults;
  }

  /** withPlcOutputs=false monta as redes sem ligar as saídas digitais (CLP e microcontrolador) à alimentação. */
  private buildNets(withPlcOutputs = true, open?: { component: string; path: readonly string[] }): { uf: UnionFind; sources: SourceInfo[]; analogSources: NetView['analogSources'] } {
    const uf = new UnionFind();
    const sources: SourceInfo[] = [];
    const analogSources: NetView['analogSources'] = [];
    for (const [cid, m] of this.manifests) {
      for (const t of m.terminals) uf.add(term(cid, t.id));
      const sourceCount = m.behaviors.filter((x) => x.type === 'power-source' || x.type === 'three-phase-source').length;
      const isOpen = (terminals: readonly string[]) => open?.component === cid && open.path.every((t) => terminals.includes(t));
      m.behaviors.forEach((b, i) => {
        if ((b.type === 'contact' || b.type === 'bridge') && isOpen(b.terminals)) return;
        const key = sourceCount > 1 ? `${cid}#${i}` : cid;
        switch (b.type) {
          case 'bridge':
            for (let k = 1; k < b.terminals.length; k++) uf.union(term(cid, b.terminals[0]!), term(cid, b.terminals[k]!));
            break;
          case 'contact': {
            const v = this.getState(cid, b.controlledBy);
            const actuated = typeof v === 'number' ? v === b.activeWhen : v === true;
            if (actuated !== b.normallyClosed) uf.union(term(cid, b.terminals[0]), term(cid, b.terminals[1]));
            break;
          }
          case 'power-source':
            sources.push({
              key,
              component: cid,
              kind: 'dc',
              voltage: b.voltage,
              ...(b.maxCurrentMa === undefined ? {} : { maxCurrentMa: b.maxCurrentMa }),
              labels: [
                { label: `${key}+`, source: key, component: cid, terminal: b.positive, cls: `${b.kind.toUpperCase()}+${b.voltage}V` },
                { label: `${key}-`, source: key, component: cid, terminal: b.negative, cls: '0V' },
              ],
            });
            break;
          case 'three-phase-source':
            sources.push({
              key,
              component: cid,
              kind: 'three-phase',
              voltage: b.voltage,
              labels: b.phases.map((t, phaseIndex) => ({
                label: `${key}~${t}`,
                source: key,
                component: cid,
                terminal: t,
                cls: `3~${b.voltage}V:${phaseIndex}`,
                phaseIndex,
              })),
            });
            break;
          case 'analog-source':
            analogSources.push({ component: cid, sig: b.terminals[0], com: b.terminals[1], signal: b.signal, value: this.getState(cid, b.state) as number });
            break;
          case 'analog-transmitter': {
            const x = this.getState(cid, b.state) as number;
            const lo = Math.min(b.outMin, b.outMax);
            const hi = Math.max(b.outMin, b.outMax);
            const lin = b.outMin + ((x - b.rangeMin) * (b.outMax - b.outMin)) / (b.rangeMax - b.rangeMin);
            // sem valor válido: 0 (em 4–20 mA, falha NAMUR)
            const value = Number.isFinite(lin) ? Math.min(hi, Math.max(lo, lin)) : 0;
            analogSources.push({ component: cid, sig: b.terminals[0], com: b.terminals[1], signal: b.signal, value });
            break;
          }
          case 'plc-runtime': {
            // saídas tipo fonte (PNP): Q ligado conecta o borne ao + de alimentação
            const plc = this.plcs.get(cid);
            const active = this.getState(cid, b.poweredState) === true && this.getState(cid, b.runState) === true;
            if (plc && active && withPlcOutputs) {
              for (const q of plc.system.digitalOutputs) if (plc.outputs[q.address]) uf.union(term(q.component, q.supply), term(q.component, q.terminal));
            }
            // saídas analógicas: com a CPU em RUN, o valor do programa limitado à faixa; senão 0
            for (const q of plc?.system.analogOutputs ?? []) {
              const v = plc && active ? Math.max(q.min, Math.min(q.max, plc.aout[q.address] ?? 0)) : 0;
              analogSources.push({ component: q.component, sig: q.terminal, com: q.common, signal: q.signal, value: v });
            }
            break;
          }
          case 'mcu': {
            // saída HIGH (ou PWM) liga o pino ao + da placa; LOW ao −; entrada = alta impedância
            const mc = this.mcus.get(cid);
            if (!mc || mc.startedAt === null || !withPlcOutputs) break;
            for (const pin of b.pins) {
              const d = mc.drive.get(pin.terminal);
              if (d === 'output-high' || d === 'pwm') uf.union(term(cid, pin.terminal), term(cid, b.supply.positive));
              else if (d === 'output-low') uf.union(term(cid, pin.terminal), term(cid, b.supply.negative));
            }
            break;
          }
          default:
            break;
        }
      });
    }
    for (const w of this.project.wires) uf.union(term(w.from.component, w.from.terminal), term(w.to.component, w.to.terminal));
    return { uf, sources, analogSources };
  }

  private write(component: string, state: string, value: StateValue, source: StateChange['source']): void {
    const map = this.states.get(component)!;
    const previous = map.get(state)!;
    if (Object.is(previous, value)) return;
    map.set(state, value);
    const change: StateChange = { component, state, value, previous, source };
    this.listeners.forEach((l) => l(change));
  }
}

const fmtMa = (ma: number) => `${Number.isInteger(ma) ? ma : ma.toFixed(1).replace('.', ',')} mA`;

function roundProcess(v: number): number {
  return Math.round(v * PROCESS_STATE_DECIMALS) / PROCESS_STATE_DECIMALS;
}

function dedupe(faults: Fault[]): Fault[] {
  const seen = new Set<string>();
  return faults.filter((f) => (seen.has(f.message) ? false : (seen.add(f.message), true)));
}
