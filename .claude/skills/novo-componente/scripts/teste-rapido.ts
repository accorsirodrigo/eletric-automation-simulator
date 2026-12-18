/**
 * Teste rápido de um componente novo: monta um mini-quadro a partir de um cenário JSON,
 * aplica ações e confere estados esperados. Não altera nada no projeto.
 *
 *   npx tsx .claude/skills/novo-componente/scripts/teste-rapido.ts /tmp/cenario.json
 *
 * Cenário:
 * {
 *   "components": [ { "id": "PS1", "type": "power-supply-24vdc" }, { "id": "H1", "type": "meu-sinaleiro" } ],
 *   "wires": [ ["PS1.L+", "H1.X1"], ["H1.X2", "PS1.M"] ],
 *   "steps": [
 *     { "expect": { "H1.lit": true } },
 *     { "set": { "S1.pressed": true } },
 *     { "expect": { "K1.energized": true }, "faults": 0 }
 *   ]
 * }
 * "advance": ms de tempo virtual a andar no passo, depois do "set" (temporizadores, relé térmico).
 * "faults": número esperado de falhas (curto, tensão incompatível...) naquele passo; omitido = não confere.
 * "expectFault": tipo ou trecho do texto de alguma falha do passo. Tipos: "voltage-mismatch"
 *   (carga ligada em fonte de outra tensão), "short-circuit" (curto), "oscillation" (não converge).
 *   Regras da F7.0: "input-overvoltage", "reverse-polarity" (LED/opto invertido) e "overload" (orçamento de corrente).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '@quadrolab/core';
import { createRegistryFromDir } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';

type Value = boolean | number;
interface Scenario {
  components: { id: string; type: string; states?: Record<string, Value> }[];
  wires: [string, string][];
  steps: { set?: Record<string, Value>; advance?: number; expect?: Record<string, Value>; faults?: number; expectFault?: string }[];
}

const file = process.argv[2];
if (!file) {
  console.error('uso: npx tsx .claude/skills/novo-componente/scripts/teste-rapido.ts <cenario.json>');
  process.exit(2);
}
const sc = JSON.parse(readFileSync(file, 'utf8')) as Scenario;
const registry = createRegistryFromDir(join(process.cwd(), 'components'));
const ref = (s: string) => {
  const i = s.indexOf('.');
  if (i < 1) throw new Error(`referência inválida "${s}" (use COMPONENTE.borne ou COMPONENTE.estado)`);
  return { component: s.slice(0, i), name: s.slice(i + 1) };
};

const project: Project = {
  formatVersion: 1,
  name: 'teste-rapido',
  components: sc.components.map((c) => ({ id: c.id, type: c.type, ...(c.states ? { states: c.states } : {}) })),
  wires: sc.wires.map(([a, b], i) => {
    const f = ref(a);
    const t = ref(b);
    return { id: `w${i + 1}`, from: { component: f.component, terminal: f.name }, to: { component: t.component, terminal: t.name } };
  }),
};

let failed = 0;
let sim: Simulation;
try {
  sim = new Simulation(registry, project);
} catch (e) {
  // manifesto não registrado, borne inexistente, estado inválido...
  console.error(`✗ cenário inválido: ${(e as Error).message}`);
  process.exit(1);
}
sc.steps.forEach((step, n) => {
  for (const [k, v] of Object.entries(step.set ?? {})) {
    const r = ref(k);
    sim.setState(r.component, r.name, v);
  }
  if (step.advance !== undefined) sim.advance(step.advance);
  const faults = sim.lastResult.faults;
  const label = `passo ${n + 1}`;
  for (const [k, v] of Object.entries(step.expect ?? {})) {
    const r = ref(k);
    const got = sim.getState(r.component, r.name);
    const ok = Object.is(got, v);
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${label}: ${k} = ${String(got)}${ok ? '' : ` (esperado ${String(v)})`}`);
  }
  if (step.faults !== undefined && faults.length !== step.faults) {
    failed++;
    console.log(`✗ ${label}: ${faults.length} falha(s), esperado ${step.faults}`);
  }
  if (step.expectFault && !faults.some((f) => `${f.kind} ${f.message}`.toLowerCase().includes(step.expectFault!.toLowerCase()))) {
    failed++;
    console.log(`✗ ${label}: nenhuma falha contém "${step.expectFault}"`);
  }
  for (const f of faults) console.log(`  · falha (${f.kind}): ${f.message}`);
});
console.log(failed ? `\n${failed} verificação(ões) falharam` : '\nTudo certo');
process.exit(failed ? 1 : 0);
