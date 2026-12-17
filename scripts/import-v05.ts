/**
 * Converte um projeto do protótipo v0.5 (JSON exportado pelo botão "Exportar JSON")
 * para o formato 1.0 e valida contra os componentes.
 *
 *   npm run import:v05 -- quadro-lab-projeto.json [saida.project.json]
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { importPrototypeV05, validateProject, type V05Model } from '@quadrolab/core';
import { createRegistryFromDir } from '@quadrolab/core/node';

const [input, output] = process.argv.slice(2);
if (!input) {
  console.error('Uso: npm run import:v05 -- <projeto-v05.json> [saida.project.json]');
  process.exit(1);
}
const { project, warnings } = importPrototypeV05(JSON.parse(readFileSync(input, 'utf8')) as V05Model);
const issues = validateProject(project, createRegistryFromDir(join(process.cwd(), 'components')));
warnings.forEach((w) => console.warn(`⚠ ${w}`));
if (issues.length) {
  console.error(`✗ projeto convertido é inválido:\n - ${issues.join('\n - ')}`);
  process.exit(1);
}
const out = output ?? basename(input).replace(/\.json$/i, '') + '.project.json';
writeFileSync(out, JSON.stringify(project, null, 2) + '\n');
console.log(`✓ ${project.components.length} componentes, ${project.wires.length} fios → ${out}`);
