/**
 * Sistema de CLP = CPU + módulos de expansão acoplados (instâncias com expansionOf).
 *
 * Endereçamento contínuo: cada área (I, Q, AI, AQ) continua de onde a CPU parou, na ordem
 * dos slots. Ex.: CPU com I0..I3 + módulo DI8 no slot 1 → I4..I11; DI8 no slot 2 → I12..I19.
 * O programa, o Modbus e a IHM enxergam só o behavior efetivo (endereços globais).
 */
import type {
  ComponentManifest,
  PlcAnalogInput,
  PlcAnalogOutput,
  PlcDigitalIo,
  PlcExpansionBehavior,
  PlcRuntimeBehavior,
  Project,
} from './types';

/** Ponto físico: em qual componente/borne está e qual o endereço global no programa. */
interface Located {
  component: string;
  /** Endereço local no manifesto do módulo (igual ao global, para pontos da CPU). */
  local: string;
}
/** Entrada digital: `inputVoltage` é a tensão nominal do componente dono (CPU ou módulo), se declarada. */
export type PlcInputPoint = PlcDigitalIo & Located & { inputVoltage?: number };
/**
 * Saída digital: `supply` é o borne (no mesmo componente) que a saída conecta quando ligada;
 * `maxCurrentMa` é o limite declarado do componente dono, se houver.
 */
export type PlcOutputPoint = PlcDigitalIo & Located & { supply: string; maxCurrentMa?: number };
export type PlcAnalogInputPoint = PlcAnalogInput & Located;
/** Saída analógica: `common` é o borne de referência (0 V) do sinal. */
export type PlcAnalogOutputPoint = PlcAnalogOutput & Located & { common: string };

export interface PlcModuleInfo {
  id: string;
  type: string;
  slot: number;
  /** Endereços globais atribuídos ao módulo, na ordem do manifesto. */
  addresses: { local: string; address: string }[];
}

export interface PlcSystem {
  cpu: string;
  /** Behavior da CPU com as listas de I/O estendidas pelos módulos (endereços globais). */
  behavior: PlcRuntimeBehavior;
  digitalInputs: PlcInputPoint[];
  digitalOutputs: PlcOutputPoint[];
  analogInputs: PlcAnalogInputPoint[];
  analogOutputs: PlcAnalogOutputPoint[];
  modules: PlcModuleInfo[];
}

export interface PlcSystems {
  systems: Map<string, PlcSystem>;
  /** Módulo → CPU onde está acoplado (somente acoplamentos válidos). */
  moduleOf: Map<string, string>;
  issues: string[];
}

/** Só o que a resolução usa do registro (ComponentRegistry atende; o esquema também). */
export interface PlcRegistryLike {
  has(id: string): boolean;
  get(id: string): ComponentManifest;
}

const nextIndex = (addrs: string[], prefix: string) => {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  return addrs.reduce((n, a) => {
    const m = re.exec(a);
    return m ? Math.max(n, Number(m[1]) + 1) : n;
  }, 0);
};

export function plcRuntimeOf(registry: PlcRegistryLike, type: string): PlcRuntimeBehavior | undefined {
  if (!registry.has(type)) return undefined;
  return registry.get(type).behaviors.find((b): b is PlcRuntimeBehavior => b.type === 'plc-runtime');
}

export function plcExpansionOf(registry: PlcRegistryLike, type: string): PlcExpansionBehavior | undefined {
  if (!registry.has(type)) return undefined;
  return registry.get(type).behaviors.find((b): b is PlcExpansionBehavior => b.type === 'plc-expansion');
}

export function resolvePlcSystems(project: Project, registry: PlcRegistryLike): PlcSystems {
  const issues: string[] = [];
  const systems = new Map<string, PlcSystem>();
  const moduleOf = new Map<string, string>();
  const byId = new Map(project.components.map((c) => [c.id, c]));

  // módulos por CPU, ordenados por slot (sem slot: ordem no projeto, depois dos numerados)
  const attached = new Map<string, { id: string; type: string; slot?: number; order: number; b: PlcExpansionBehavior }[]>();
  project.components.forEach((c, order) => {
    const b = plcExpansionOf(registry, c.type);
    if (!c.expansionOf) {
      if (c.slot !== undefined && b) issues.push(`módulo "${c.id}": slot sem CPU (expansionOf)`);
      return;
    }
    if (!b) {
      issues.push(`componente "${c.id}": expansionOf só vale para módulos de expansão`);
      return;
    }
    const cpu = byId.get(c.expansionOf);
    const cpuB = cpu && plcRuntimeOf(registry, cpu.type);
    if (!cpu) return void issues.push(`módulo "${c.id}": CPU "${c.expansionOf}" não existe`);
    if (!cpuB) return void issues.push(`módulo "${c.id}": "${c.expansionOf}" não é um CLP`);
    if (!cpuB.expansion) return void issues.push(`módulo "${c.id}": o CLP "${cpu.id}" (${cpu.type}) não aceita módulos de expansão`);
    if (c.slot !== undefined && (!Number.isInteger(c.slot) || c.slot < 1)) issues.push(`módulo "${c.id}": slot ${c.slot} inválido (1, 2, 3...)`);
    const list = attached.get(cpu.id) ?? [];
    list.push({ id: c.id, type: c.type, ...(c.slot !== undefined ? { slot: c.slot } : {}), order, b });
    attached.set(cpu.id, list);
  });

  for (const c of project.components) {
    const cpuB = plcRuntimeOf(registry, c.type);
    if (!cpuB) continue;
    const inV = (v?: number) => (v === undefined ? {} : { inputVoltage: v });
    const maxI = (v?: number) => (v === undefined ? {} : { maxCurrentMa: v });
    const di: PlcInputPoint[] = cpuB.digitalInputs.map((x) => ({ ...x, component: c.id, local: x.address, ...inV(cpuB.inputVoltage) }));
    const dq: PlcOutputPoint[] = cpuB.digitalOutputs.map((x) => ({ ...x, component: c.id, local: x.address, supply: cpuB.supply.positive, ...maxI(cpuB.outputMaxCurrentMa) }));
    const ai: PlcAnalogInputPoint[] = (cpuB.analogInputs ?? []).map((x) => ({ ...x, component: c.id, local: x.address }));
    const aq: PlcAnalogOutputPoint[] = (cpuB.analogOutputs ?? []).map((x) => ({ ...x, component: c.id, local: x.address, common: cpuB.supply.negative }));
    const modules: PlcModuleInfo[] = [];

    const list = (attached.get(c.id) ?? []).sort((a, b) => (a.slot ?? 1e6 + a.order) - (b.slot ?? 1e6 + b.order));
    const max = cpuB.expansion?.maxModules ?? 0;
    if (list.length > max) issues.push(`CLP "${c.id}": ${list.length} módulos acoplados, o máximo é ${max}`);
    const slots = new Set<number>();
    list.forEach((m, i) => {
      const slot = m.slot ?? i + 1;
      if (slots.has(slot)) issues.push(`CLP "${c.id}": slot ${slot} usado por mais de um módulo`);
      slots.add(slot);
      moduleOf.set(m.id, c.id);
      const addresses: PlcModuleInfo['addresses'] = [];
      const take = (prefix: string, existing: string[], local: string) => {
        const address = `${prefix}${nextIndex(existing, prefix)}`;
        addresses.push({ local, address });
        return address;
      };
      for (const x of m.b.digitalInputs ?? []) {
        di.push({ ...x, component: m.id, local: x.address, ...inV(m.b.inputVoltage), address: take('I', di.map((p) => p.address), x.address) });
      }
      for (const x of m.b.digitalOutputs ?? []) {
        dq.push({ ...x, component: m.id, local: x.address, supply: m.b.outputSupply!, ...maxI(m.b.outputMaxCurrentMa), address: take('Q', dq.map((p) => p.address), x.address) });
      }
      for (const x of m.b.analogInputs ?? []) ai.push({ ...x, component: m.id, local: x.address, address: take('AI', ai.map((p) => p.address), x.address) });
      for (const x of m.b.analogOutputs ?? []) {
        aq.push({ ...x, component: m.id, local: x.address, common: m.b.analogCommon!, address: take('AQ', aq.map((p) => p.address), x.address) });
      }
      modules.push({ id: m.id, type: m.type, slot, addresses });
    });

    // no behavior efetivo, `terminal` de pontos de módulo é "<módulo>.<borne>" (só informativo)
    const where = (p: Located & { terminal: string }) => (p.component === c.id ? p.terminal : `${p.component}.${p.terminal}`);
    const dig = (p: PlcInputPoint): PlcDigitalIo => ({ terminal: where(p), address: p.address });
    const ana = <T extends PlcAnalogInput>(p: T & Located): PlcAnalogInput => ({
      terminal: where(p), address: p.address, signal: p.signal, min: p.min, max: p.max, unit: p.unit,
    });
    const behavior: PlcRuntimeBehavior = {
      ...cpuB,
      digitalInputs: di.map(dig),
      digitalOutputs: dq.map(dig),
      analogInputs: ai.map(ana),
      analogOutputs: aq.map(ana) as PlcAnalogOutput[],
    };
    systems.set(c.id, { cpu: c.id, behavior, digitalInputs: di, digitalOutputs: dq, analogInputs: ai, analogOutputs: aq, modules });
  }
  return { systems, moduleOf, issues };
}
