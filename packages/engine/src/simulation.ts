import {
  resolvePlcSystems,
  validateProject,
  type PlcSystem,
  type ComponentManifest,
  type ComponentRegistry,
  type PlcProgram,
  type PlcRuntimeBehavior,
  type ProcessBehavior,
  type Project,
  type StateDef,
} from '@quadrolab/core';
import { PlcRuntime, addressSpaceOf, compileProgram, type PlcMemorySnapshot } from '@quadrolab/plc';
import { UnionFind } from './union-find';

export type StateValue = boolean | number;

export interface Fault {
  kind: 'short-circuit' | 'oscillation' | 'voltage-mismatch';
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
  labels: PotentialLabel[];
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
  /** Módulo de expansão → CPU. */
  private readonly moduleOf: Map<string, string>;
  private nets?: NetView;
  private now = 0;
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
        if (b.type !== 'process') continue;
        const v = states.get(b.state);
        const value = Math.min(b.max, Math.max(b.min, typeof v === 'number' && Number.isFinite(v) ? v : b.min));
        states.set(b.state, roundProcess(value));
        const decay = b.model === 'first-order' ? Math.exp(-PROCESS_STEP_MS / ((b.timeConstantS ?? 1) * 1000)) : 1;
        this.processes.push({ component: c.id, behavior: b, value, decay });
      }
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
      const due = [...this.plcs.values()].filter((p) => this.plcActive(p.component));
      const nextScan = due.length ? Math.min(...due.map((p) => p.nextScanAt)) : Infinity;
      const nextProcess = this.processes.length ? this.nextProcessAt : Infinity;
      const nextAt = Math.min(nextScan, nextProcess);
      if (nextAt > target) break;
      this.now = nextAt;
      // no mesmo instante: primeiro o processo (física), depois a varredura lê as entradas
      if (nextProcess === nextAt) {
        this.nextProcessAt = nextAt + PROCESS_STEP_MS;
        if (this.stepProcesses()) this.solve();
      }
      if (nextScan !== nextAt) continue;
      let changed = false;
      for (const p of due.filter((x) => x.nextScanAt === nextAt)) {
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
    }
    this.now = target;
    // CLPs parados/desligados não acumulam atraso de varredura
    for (const p of this.plcs.values()) if (!this.plcActive(p.component)) p.nextScanAt = this.now + p.behavior.scanTimeMs;
    return this.last;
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

  private plcActive(component: string): boolean {
    const p = this.plcs.get(component)!;
    return this.getState(component, p.behavior.poweredState) === true && this.getState(component, p.behavior.runState) === true;
  }

  private readPlcInputs(p: PlcController): { inputs: Record<string, boolean>; analog: Record<string, number | null> } {
    const nets = this.nets!;
    const netOf = (t: string) => nets.uf.find(term(p.component, t));
    const mNet = netOf(p.behavior.supply.negative);
    // fontes CC cujo 0 V é a referência (M) do CLP
    const refSources = nets.sources.filter((s) => s.kind === 'dc' && nets.labelsByNet.get(mNet)?.has(`${s.key}-`)).map((s) => s.key);
    const inputs: Record<string, boolean> = {};
    for (const di of p.system.digitalInputs) {
      const labels = nets.labelsByNet.get(nets.uf.find(term(di.component, di.terminal)));
      inputs[di.address] = !!labels && refSources.some((k) => labels.has(`${k}+`));
    }
    const analog: Record<string, number | null> = {};
    for (const ai of p.system.analogInputs) {
      const v = this.analogAt(nets, term(ai.component, ai.terminal), mNet, ai.signal);
      analog[ai.address] = v === null ? null : Math.max(ai.min, Math.min(ai.max, v));
    }
    return { inputs, analog };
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
              const closes = (pa.has(plus) && pb.has(minus)) || (pb.has(plus) && pa.has(minus));
              if (!closes) continue;
              if (b.ratedVoltage !== undefined && b.ratedVoltage !== s.voltage) {
                faults.push({
                  kind: 'voltage-mismatch',
                  message: `${cid}: carga de ${b.ratedVoltage} V ligada em fonte de ${s.voltage} V (${s.component})`,
                  components: [cid, s.component],
                });
                continue;
              }
              energized = true;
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
          } else if (b.type === 'plc-expansion') {
            // alimentado pelo barramento: acoplado a uma CPU alimentada
            const cpu = this.moduleOf.get(cid);
            const p = cpu ? this.plcs.get(cpu) : undefined;
            propose(cid, b.poweredState, !!p && this.getState(cpu!, p.behavior.poweredState) === true);
          } else if (b.type === 'threshold') {
            const x = this.getState(cid, b.input) as number;
            const at = typeof b.at === 'number' ? b.at : (this.getState(cid, b.at) as number);
            const h = b.hysteresis ?? 0;
            const on = this.getState(cid, b.state) === true;
            let next = false;
            if (Number.isFinite(x) && Number.isFinite(at)) {
              next = b.mode === 'above' ? x >= (on ? at - h : at) : x <= (on ? at + h : at);
            }
            propose(cid, b.state, next);
          } else if (b.type === 'analog-meter') {
            const v = this.analogAt(this.nets, term(cid, b.terminals[0]), uf.find(term(cid, b.terminals[1])), b.signal);
            propose(cid, b.state, v === null ? Number.NaN : Math.round(v * 1000) / 1000);
          }
        }
      }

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
    this.last = { iterations, stable, faults: dedupe(faults) };
    return this.last;
  }

  private buildNets(): { uf: UnionFind; sources: SourceInfo[]; analogSources: NetView['analogSources'] } {
    const uf = new UnionFind();
    const sources: SourceInfo[] = [];
    const analogSources: NetView['analogSources'] = [];
    for (const [cid, m] of this.manifests) {
      for (const t of m.terminals) uf.add(term(cid, t.id));
      const sourceCount = m.behaviors.filter((x) => x.type === 'power-source' || x.type === 'three-phase-source').length;
      m.behaviors.forEach((b, i) => {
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
            if (plc && active) {
              for (const q of plc.system.digitalOutputs) if (plc.outputs[q.address]) uf.union(term(q.component, q.supply), term(q.component, q.terminal));
            }
            // saídas analógicas: com a CPU em RUN, o valor do programa limitado à faixa; senão 0
            for (const q of plc?.system.analogOutputs ?? []) {
              const v = plc && active ? Math.max(q.min, Math.min(q.max, plc.aout[q.address] ?? 0)) : 0;
              analogSources.push({ component: q.component, sig: q.terminal, com: q.common, signal: q.signal, value: v });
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

function roundProcess(v: number): number {
  return Math.round(v * PROCESS_STATE_DECIMALS) / PROCESS_STATE_DECIMALS;
}

function dedupe(faults: Fault[]): Fault[] {
  const seen = new Set<string>();
  return faults.filter((f) => (seen.has(f.message) ? false : (seen.add(f.message), true)));
}
