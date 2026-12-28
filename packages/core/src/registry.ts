// Validador pré-compilado do JSON Schema (scripts/gen-validator.ts): sem eval em runtime.
import validateSchema from './generated/manifest-validator.js';
import type { ComponentManifest } from './types';

export class ManifestValidationError extends Error {
  constructor(
    public readonly manifestId: string,
    public readonly issues: string[],
  ) {
    super(`Manifesto inválido "${manifestId}":\n - ${issues.join('\n - ')}`);
    this.name = 'ManifestValidationError';
  }
}

const samePair = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((t) => b.includes(t));

/** Valida estrutura (JSON Schema) e semântica (referências internas). Retorna lista de problemas. */
export function validateManifest(input: unknown): string[] {
  if (!validateSchema(input)) {
    return (validateSchema.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
  }
  const m = input as ComponentManifest;
  const issues: string[] = [];
  const terminalIds = new Set<string>();
  for (const t of m.terminals) {
    if (terminalIds.has(t.id)) issues.push(`terminal duplicado "${t.id}"`);
    terminalIds.add(t.id);
  }
  const states = new Map((m.states ?? []).map((s) => [s.id, s]));
  if (states.size !== (m.states ?? []).length) issues.push('estado duplicado');
  for (const s of m.states ?? []) {
    if (typeof s.default !== s.type) issues.push(`estado "${s.id}": default não é ${s.type}`);
    const kind = s.control?.kind;
    if ((kind === 'momentary' || kind === 'toggle') && s.type !== 'boolean') issues.push(`estado "${s.id}": ${kind} exige boolean`);
    if ((kind === 'selector' || kind === 'slider') && s.type !== 'number') issues.push(`estado "${s.id}": ${kind} exige number`);
    if (kind === 'selector') {
      const values = (s.control?.options ?? []).map((o) => o.value);
      if (values.length < 2) issues.push(`estado "${s.id}": selector exige options (>= 2)`);
      if (!values.includes(s.default as number)) issues.push(`estado "${s.id}": default não está em options`);
      if (new Set(values).size !== values.length) issues.push(`estado "${s.id}": options com valores repetidos`);
    }
  }

  const needTerminal = (where: string, id: string) => {
    if (!terminalIds.has(id)) issues.push(`${where}: terminal "${id}" não existe`);
  };
  const needBoolState = (where: string, id: string) => {
    const s = states.get(id);
    if (!s) issues.push(`${where}: estado "${id}" não existe`);
    else if (s.type !== 'boolean') issues.push(`${where}: estado "${id}" precisa ser boolean`);
  };

  const writtenStates = new Set<string>();
  const needEngineState = (where: string, id: string) => {
    needBoolState(where, id);
    if (states.get(id)?.control) issues.push(`${where}: estado "${id}" é escrito pela engine e não pode ter control`);
    if (writtenStates.has(id)) issues.push(`${where}: estado "${id}" escrito por mais de uma carga`);
    writtenStates.add(id);
  };
  const needNumberEngineState = (where: string, id: string) => {
    const s = states.get(id);
    if (!s) issues.push(`${where}: estado "${id}" não existe`);
    else if (s.type !== 'number') issues.push(`${where}: estado "${id}" precisa ser number`);
    else if (s.control) issues.push(`${where}: estado "${id}" é escrito pela engine e não pode ter control`);
    if (writtenStates.has(id)) issues.push(`${where}: estado "${id}" escrito por mais de uma carga`);
    writtenStates.add(id);
  };
  const checkIo = (
    where: string,
    b: { digitalInputs?: { terminal: string; address: string }[]; digitalOutputs?: { terminal: string; address: string }[]; analogInputs?: { terminal: string; address: string; min: number; max: number }[]; analogOutputs?: { terminal: string; address: string; min: number; max: number }[] },
  ) => {
    const io = [...(b.digitalInputs ?? []), ...(b.digitalOutputs ?? []), ...(b.analogInputs ?? []), ...(b.analogOutputs ?? [])];
    io.forEach((x) => needTerminal(where, x.terminal));
    distinct(where, io.map((x) => x.terminal));
    const addrs = io.map((x) => x.address);
    if (new Set(addrs).size !== addrs.length) issues.push(`${where}: endereços repetidos`);
    (b.digitalInputs ?? []).forEach((x) => /^I\d+$/.test(x.address) || issues.push(`${where}: entrada "${x.address}" deve ser I<n>`));
    (b.digitalOutputs ?? []).forEach((x) => /^Q\d+$/.test(x.address) || issues.push(`${where}: saída "${x.address}" deve ser Q<n>`));
    [...(b.analogInputs ?? []), ...(b.analogOutputs ?? [])].forEach((x) => x.min < x.max || issues.push(`${where}: ${x.address} com faixa inválida`));
  };
  const checkElectrical = (where: string, b: { inputVoltage?: number; outputMaxCurrentMa?: number; digitalInputs?: unknown[]; digitalOutputs?: unknown[] }) => {
    if (b.inputVoltage !== undefined && !(b.digitalInputs ?? []).length) issues.push(`${where}: inputVoltage sem entradas digitais`);
    if (b.outputMaxCurrentMa !== undefined && !(b.digitalOutputs ?? []).length) issues.push(`${where}: outputMaxCurrentMa sem saídas digitais`);
  };
  const distinct = (where: string, ts: string[]) => {
    if (new Set(ts).size !== ts.length) issues.push(`${where}: bornes repetidos`);
  };
  m.behaviors.forEach((b, i) => {
    const where = `behaviors[${i}] (${b.type})`;
    switch (b.type) {
      case 'power-source':
        needTerminal(where, b.positive);
        needTerminal(where, b.negative);
        if (b.positive === b.negative) issues.push(`${where}: positivo e negativo iguais`);
        break;
      case 'three-phase-source':
        b.phases.forEach((t) => needTerminal(where, t));
        distinct(where, b.phases);
        break;
      case 'load':
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        needEngineState(where, b.state);
        if (b.currentState !== undefined) {
          if (states.get(b.currentState)?.type !== 'number') issues.push(`${where}: currentState "${b.currentState}" precisa ser um estado number`);
          if (b.currentMa !== undefined) issues.push(`${where}: informe currentMa ou currentState (só um)`);
        }
        break;
      case 'current-sensor':
        for (const path of b.paths) {
          path.forEach((t) => needTerminal(where, t));
          distinct(where, path);
          const conducts = m.behaviors.some(
            (x) => (x.type === 'contact' && samePair(x.terminals, path)) || (x.type === 'bridge' && path.every((t) => x.terminals.includes(t))),
          );
          if (!conducts) issues.push(`${where}: caminho ${path.join('-')} precisa de um contact ou bridge nesses bornes`);
        }
        needNumberEngineState(where, b.state);
        break;
      case 'flow-source':
        needTerminal(where, b.terminal);
        needBoolState(where, b.activeState);
        break;
      case 'flow-sink':
        needTerminal(where, b.terminal);
        needEngineState(where, b.state);
        break;
      case 'three-phase-load':
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        needEngineState(where, b.state);
        if (b.reverseState) needEngineState(where, b.reverseState);
        break;
      case 'contact': {
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        const s = states.get(b.controlledBy);
        if (!s) issues.push(`${where}: estado "${b.controlledBy}" não existe`);
        else if (s.type === 'boolean' && b.activeWhen !== undefined) issues.push(`${where}: activeWhen só vale para estado number`);
        else if (s.type === 'number') {
          if (b.activeWhen === undefined) issues.push(`${where}: estado "${b.controlledBy}" é number, informe activeWhen`);
          else if (s.control?.options && !s.control.options.some((o) => o.value === b.activeWhen)) {
            issues.push(`${where}: activeWhen ${b.activeWhen} não é uma posição de "${b.controlledBy}"`);
          }
        }
        break;
      }
      case 'bridge':
        b.terminals.forEach((t) => needTerminal(where, t));
        break;
      case 'analog-source': {
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        const s = states.get(b.state);
        if (!s) issues.push(`${where}: estado "${b.state}" não existe`);
        else if (s.type !== 'number' || !s.control) issues.push(`${where}: estado "${b.state}" precisa ser number com control`);
        break;
      }
      case 'plc-expansion': {
        needEngineState(where, b.poweredState);
        checkIo(where, b);
        checkElectrical(where, b);
        if ((b.digitalOutputs ?? []).length) {
          if (!b.outputSupply) issues.push(`${where}: outputSupply obrigatório com saídas digitais`);
          else needTerminal(where, b.outputSupply);
        }
        if ((b.analogOutputs ?? []).length) {
          if (!b.analogCommon) issues.push(`${where}: analogCommon obrigatório com saídas analógicas`);
          else needTerminal(where, b.analogCommon);
        }
        const n = ['digitalInputs', 'digitalOutputs', 'analogInputs', 'analogOutputs'].reduce((k, f) => k + ((b as unknown as Record<string, unknown[]>)[f]?.length ?? 0), 0);
        if (!n) issues.push(`${where}: módulo sem pontos de I/O`);
        if (m.behaviors.some((x) => x.type === 'plc-runtime')) issues.push(`${where}: um componente não pode ser CPU e módulo`);
        break;
      }
      case 'timer': {
        b.inputs.forEach((id) => needBoolState(where, id));
        if (new Set(b.inputs).size !== b.inputs.length) issues.push(`${where}: inputs repetidos`);
        if (b.inputs.includes(b.output)) issues.push(`${where}: output não pode ser também entrada`);
        if (b.latch) {
          if (b.mode !== 'on-delay') issues.push(`${where}: latch só vale para mode on-delay`);
          const s = states.get(b.output);
          needBoolState(where, b.output);
          if (s && s.control?.kind !== 'toggle') issues.push(`${where}: com latch, o estado "${b.output}" precisa de control toggle (rearme)`);
          if (writtenStates.has(b.output)) issues.push(`${where}: estado "${b.output}" escrito por mais de uma carga`);
          writtenStates.add(b.output);
        } else needEngineState(where, b.output);
        if ((b.presetMs === undefined) === (b.presetState === undefined)) issues.push(`${where}: informe presetMs ou presetState (só um)`);
        if (b.presetState !== undefined) {
          const s = states.get(b.presetState);
          if (!s) issues.push(`${where}: estado "${b.presetState}" não existe`);
          else if (s.type !== 'number') issues.push(`${where}: estado "${b.presetState}" precisa ser number`);
        } else if (b.presetUnit !== undefined) issues.push(`${where}: presetUnit só vale com presetState`);
        if (b.elapsed !== undefined) needNumberEngineState(where, b.elapsed);
        break;
      }
      case 'analog-meter':
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        needNumberEngineState(where, b.state);
        if (!(b.min < b.max)) issues.push(`${where}: faixa inválida`);
        break;
      case 'process': {
        if (b.adjustable) {
          const own = states.get(b.state);
          if (own?.type !== 'number' || own.control?.kind !== 'slider') issues.push(`${where}: adjustable exige "${b.state}" number com slider`);
          if (writtenStates.has(b.state)) issues.push(`${where}: estado "${b.state}" escrito por mais de uma carga`);
          writtenStates.add(b.state);
        } else needNumberEngineState(where, b.state);
        if (!(b.min < b.max)) issues.push(`${where}: faixa inválida`);
        if (b.model === 'first-order' && b.timeConstantS === undefined) issues.push(`${where}: first-order exige timeConstantS`);
        if (b.model === 'integrator' && (b.timeConstantS !== undefined || b.base !== undefined)) issues.push(`${where}: timeConstantS/base só valem para first-order`);
        b.inputs.forEach((inp, k) => {
          if (inp.state === undefined) return;
          const s = states.get(inp.state);
          const w = `${where} inputs[${k}]`;
          if (!s) issues.push(`${w}: estado "${inp.state}" não existe`);
          else if (inp.state === b.state) issues.push(`${w}: o processo não pode ser entrada de si mesmo`);
          else if (s.type === 'number') {
            const lo = inp.min ?? s.control?.min;
            const hi = inp.max ?? s.control?.max;
            if (lo === undefined || hi === undefined) issues.push(`${w}: informe min/max do estado "${inp.state}"`);
            else if (!(lo < hi)) issues.push(`${w}: faixa inválida`);
          } else if (inp.min !== undefined || inp.max !== undefined) issues.push(`${w}: min/max só valem para estado number`);
        });
        break;
      }
      case 'analog-transmitter': {
        b.terminals.forEach((t) => needTerminal(where, t));
        distinct(where, b.terminals);
        const s = states.get(b.state);
        if (!s) issues.push(`${where}: estado "${b.state}" não existe`);
        else if (s.type !== 'number') issues.push(`${where}: estado "${b.state}" precisa ser number`);
        if (b.rangeMin === b.rangeMax) issues.push(`${where}: rangeMin e rangeMax iguais`);
        if (b.outMin === b.outMax) issues.push(`${where}: outMin e outMax iguais`);
        break;
      }
      case 'threshold': {
        const s = states.get(b.input);
        if (!s) issues.push(`${where}: estado "${b.input}" não existe`);
        else if (s.type !== 'number') issues.push(`${where}: estado "${b.input}" precisa ser number`);
        if (typeof b.at === 'string') {
          const a = states.get(b.at);
          if (!a) issues.push(`${where}: estado "${b.at}" não existe`);
          else if (a.type !== 'number') issues.push(`${where}: estado "${b.at}" precisa ser number`);
        }
        needEngineState(where, b.state);
        break;
      }
      case 'mcu': {
        needTerminal(where, b.supply.positive);
        needTerminal(where, b.supply.negative);
        needEngineState(where, b.poweredState);
        if (b.resetState !== undefined) {
          const r = states.get(b.resetState);
          if (!r) issues.push(`${where}: estado "${b.resetState}" não existe`);
          else if (r.type !== 'boolean' || r.control?.kind !== 'momentary') issues.push(`${where}: resetState precisa ser boolean momentary`);
        }
        b.pins.forEach((p) => {
          needTerminal(where, p.terminal);
          if (p.levelState !== undefined) needEngineState(where, p.levelState);
        });
        distinct(where, b.pins.map((p) => p.terminal));
        const bits = b.pins.map((p) => `${p.port}${p.bit}`);
        if (new Set(bits).size !== bits.length) issues.push(`${where}: dois bornes no mesmo pino do chip`);
        const adcs = b.pins.flatMap((p) => (p.adc === undefined ? [] : [p.adc]));
        if (new Set(adcs).size !== adcs.length) issues.push(`${where}: canal de ADC repetido`);
        if ([b.supply.positive, b.supply.negative].some((t) => b.pins.some((p) => p.terminal === t))) issues.push(`${where}: borne de alimentação não pode ser pino`);
        if (m.behaviors.filter((x) => x.type === 'mcu' || x.type === 'plc-runtime').length > 1) issues.push(`${where}: só um controlador (mcu ou plc-runtime) por componente`);
        break;
      }
      case 'plc-runtime': {
        needTerminal(where, b.supply.positive);
        needTerminal(where, b.supply.negative);
        needEngineState(where, b.poweredState);
        const run = states.get(b.runState);
        if (!run) issues.push(`${where}: estado "${b.runState}" não existe`);
        else if (run.type !== 'boolean' || run.control?.kind !== 'toggle') issues.push(`${where}: runState precisa ser boolean toggle`);
        checkIo(where, b);
        checkElectrical(where, b);
        if (b.expansion && (!Number.isInteger(b.expansion.maxModules) || b.expansion.maxModules < 1)) issues.push(`${where}: expansion.maxModules inválido`);
        if (m.behaviors.filter((x) => x.type === 'plc-runtime').length > 1) issues.push(`${where}: só um plc-runtime por componente`);
        if (b.modbus) {
          const mb = b.modbus;
          const nAi = (b.analogInputs ?? []).length;
          const ranges: [string, string, number, number][] = [
            ['coil', 'saídas Q', mb.outputs, b.digitalOutputs.length],
            ['coil', 'memórias M', mb.memory, b.memoryBits],
            ['discrete-input', 'entradas I', mb.inputs, b.digitalInputs.length],
            ['holding-register', 'words MW', mb.words, b.memoryWords ?? 0],
            ['holding-register', 'memórias REAL MD', mb.reals ?? 0, mb.reals === undefined ? 0 : (b.memoryReals ?? 0) * 2],
            ['input-register', 'analógicas (bruto)', mb.analogRaw, nAi],
            ['input-register', 'analógicas (float)', mb.analogFloat, nAi * 2],
            ['input-register', 'temporizadores (ms)', mb.timerElapsed, b.timers * 2],
            ['input-register', 'saídas analógicas (float)', mb.analogOutFloat ?? 0, mb.analogOutFloat === undefined ? 0 : (b.analogOutputs ?? []).length * 2],
            ['input-register', 'contadores (CV)', mb.counterValue ?? 0, mb.counterValue === undefined ? 0 : b.counters ?? 0],
            ['input-register', 'malhas PID (float)', mb.pidFloat ?? 0, mb.pidFloat === undefined ? 0 : (b.pidLoops ?? 0) * 6],
          ];
          if ((b.memoryReals ?? 0) > 0 && mb.reals === undefined) issues.push(`${where}: modbus.reals obrigatório com memoryReals`);
          if ((b.analogOutputs ?? []).length && mb.analogOutFloat === undefined) issues.push(`${where}: modbus.analogOutFloat obrigatório com saídas analógicas`);
          for (const [i, a] of ranges.entries()) {
            if (a[2] + a[3] > 65536) issues.push(`${where}: modbus ${a[1]} passa de 65535`);
            for (const c of ranges.slice(i + 1)) {
              if (a[0] === c[0] && a[3] > 0 && c[3] > 0 && a[2] < c[2] + c[3] && c[2] < a[2] + a[3]) {
                issues.push(`${where}: modbus ${a[1]} e ${c[1]} se sobrepõem (${a[0]})`);
              }
            }
          }
        }
        break;
      }
    }
  });
  if (m.appearance?.indicatorState && !states.has(m.appearance.indicatorState)) {
    issues.push(`appearance.indicatorState "${m.appearance.indicatorState}" não existe`);
  }
  return issues;
}

/**
 * Registro de tipos de componente. Aceita manifestos em tempo de execução —
 * é assim que uma variante nova entra no sistema sem recompilar a UI.
 */
export class ComponentRegistry {
  private readonly manifests = new Map<string, ComponentManifest>();

  register(input: unknown): ComponentManifest {
    const id = (input as { id?: unknown })?.id;
    const issues = validateManifest(input);
    if (issues.length) throw new ManifestValidationError(typeof id === 'string' ? id : '?', issues);
    const m = structuredClone(input) as ComponentManifest;
    const existing = this.manifests.get(m.id);
    if (existing && existing.version === m.version && JSON.stringify(existing) !== JSON.stringify(m)) {
      throw new ManifestValidationError(m.id, [`versão ${m.version} já registrada com conteúdo diferente; incremente a versão`]);
    }
    this.manifests.set(m.id, Object.freeze(m));
    return m;
  }

  registerAll(inputs: unknown[]): void {
    inputs.forEach((m) => this.register(m));
  }

  get(id: string): ComponentManifest {
    const m = this.manifests.get(id);
    if (!m) throw new Error(`Tipo de componente não registrado: "${id}"`);
    return m;
  }

  has(id: string): boolean {
    return this.manifests.has(id);
  }

  list(): ComponentManifest[] {
    return [...this.manifests.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }
}
