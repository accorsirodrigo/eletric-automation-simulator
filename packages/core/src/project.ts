import { resolvePlcSystems } from './plc-system';
import type { ComponentRegistry } from './registry';
import { PROJECT_FORMAT_VERSION, type Project } from './types';

/** Valida um projeto contra o registro. Retorna lista de problemas (vazia = ok). */
export function validateProject(project: Project, registry: ComponentRegistry): string[] {
  const issues: string[] = [];
  if (project.formatVersion !== PROJECT_FORMAT_VERSION) {
    issues.push(`formatVersion ${String(project.formatVersion)} não suportado (esperado ${PROJECT_FORMAT_VERSION})`);
  }
  const instances = new Map<string, string>();
  for (const c of project.components) {
    if (instances.has(c.id)) issues.push(`componente duplicado "${c.id}"`);
    if (!registry.has(c.type)) issues.push(`componente "${c.id}": tipo "${c.type}" não registrado`);
    instances.set(c.id, c.type);
    if (c.states && registry.has(c.type)) {
      const m = registry.get(c.type);
      const defs = m.states ?? [];
      // condição inicial de processo simulado (nível, temperatura) pode ser definida por instância
      const processStates = new Set(m.behaviors.flatMap((b) => (b.type === 'process' ? [b.state] : [])));
      for (const [sid, value] of Object.entries(c.states)) {
        const def = defs.find((s) => s.id === sid);
        if (!def) issues.push(`componente "${c.id}": estado inicial "${sid}" não existe`);
        else if (!def.control && !processStates.has(sid)) issues.push(`componente "${c.id}": estado "${sid}" é calculado, não pode ter valor inicial`);
        else if (typeof value !== def.type) issues.push(`componente "${c.id}": estado "${sid}" espera ${def.type}`);
        else if (def.control?.kind === 'selector' && !def.control.options?.some((o) => o.value === value)) {
          issues.push(`componente "${c.id}": posição ${String(value)} inválida para "${sid}"`);
        }
      }
    }
  }
  for (const c of project.components) {
    if (!c.program || !registry.has(c.type)) continue;
    const plc = registry.get(c.type).behaviors.find((b) => b.type === 'plc-runtime');
    if (!plc) issues.push(`componente "${c.id}": tem programa mas o tipo "${c.type}" não é um controlador`);
    else if (!plc.languages.includes(c.program.language)) {
      issues.push(`componente "${c.id}": linguagem "${c.program.language}" não suportada (aceita ${plc.languages.join(', ')})`);
    }
  }
  for (const c of project.components) {
    if (!c.firmware || !registry.has(c.type)) continue;
    if (!registry.get(c.type).behaviors.some((b) => b.type === 'mcu')) issues.push(`componente "${c.id}": tem firmware mas o tipo "${c.type}" não é um microcontrolador`);
    else if (c.firmware.format !== 'ihex' || typeof c.firmware.hex !== 'string') issues.push(`componente "${c.id}": firmware deve ser { format: "ihex", name, hex }`);
  }
  if (!issues.some((i) => i.includes('não registrado'))) issues.push(...resolvePlcSystems(project, registry).issues);
  const checkRef = (where: string, component: string, terminal: string) => {
    const type = instances.get(component);
    if (!type) return issues.push(`${where}: componente "${component}" não existe`);
    if (!registry.has(type)) return;
    if (!registry.get(type).terminals.some((t) => t.id === terminal)) {
      issues.push(`${where}: borne "${component}.${terminal}" não existe`);
    }
  };
  const wireIds = new Set<string>();
  for (const w of project.wires) {
    if (wireIds.has(w.id)) issues.push(`fio duplicado "${w.id}"`);
    wireIds.add(w.id);
    checkRef(`fio ${w.id}`, w.from.component, w.from.terminal);
    checkRef(`fio ${w.id}`, w.to.component, w.to.terminal);
    if (w.route !== undefined && w.route !== 'curve' && w.route !== 'ortho') issues.push(`fio ${w.id}: rota "${String(w.route)}" inválida (curve ou ortho)`);
    if (w.points !== undefined) {
      const ok = Array.isArray(w.points) && w.points.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
      if (!ok) issues.push(`fio ${w.id}: pontos de rota inválidos (esperado [{ x, y }] em mm)`);
    }
  }
  const used = new Set<string>();
  for (const b of project.modbus?.bindings ?? []) {
    const key = `${b.table}:${b.address}`;
    if (used.has(key)) issues.push(`modbus: endereço ${key} usado mais de uma vez`);
    used.add(key);
    const [cid, sid] = b.ref.split('.');
    const type = cid ? instances.get(cid) : undefined;
    if (!type || !sid) {
      issues.push(`modbus ${key}: ref "${b.ref}" inválida`);
      continue;
    }
    if (!registry.has(type)) continue;
    const state = registry.get(type).states?.find((s) => s.id === sid);
    if (!state) issues.push(`modbus ${key}: estado "${b.ref}" não existe`);
    else {
      const bit = b.table === 'coil' || b.table === 'discrete-input';
      if (bit && state.type !== 'boolean') issues.push(`modbus ${key}: "${b.ref}" não é boolean`);
      const writable = b.table === 'coil' || b.table === 'holding-register';
      if (writable && !state.control) issues.push(`modbus ${key}: "${b.ref}" é somente leitura (use discrete-input/input-register)`);
    }
  }
  return issues;
}
