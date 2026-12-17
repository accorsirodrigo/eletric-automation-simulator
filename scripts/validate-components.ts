/**
 * Valida todos os manifestos de components/ e os projetos de examples/,
 * e regenera schemas/component-manifest.v1.json a partir do schema em TS.
 *   npm run validate:components
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { generateValidator } from './gen-validator';
import { join } from 'node:path';
import { ComponentRegistry, componentManifestSchema, validateManifest, validateProject } from '@quadrolab/core';
import { loadManifestsFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';

const root = process.cwd();
mkdirSync(join(root, 'schemas'), { recursive: true });
writeFileSync(join(root, 'schemas/component-manifest.v1.json'), JSON.stringify(componentManifestSchema, null, 2) + '\n');

const genPath = join(root, 'packages/core/src/generated/manifest-validator.js');
if (readFileSync(genPath, 'utf8') !== generateValidator()) {
  console.error('✗ validador gerado desatualizado: rode `npm run gen:validator`');
  process.exit(1);
}

let failed = false;
const registry = new ComponentRegistry();
for (const m of loadManifestsFromDir(join(root, 'components'))) {
  const id = (m as { id?: string }).id ?? '?';
  const issues = validateManifest(m);
  if (issues.length) {
    failed = true;
    console.error(`✗ ${id}\n  - ${issues.join('\n  - ')}`);
  } else {
    registry.register(m);
    console.log(`✓ componente ${id}`);
  }
}
for (const f of readdirSync(join(root, 'examples')).filter((f) => f.endsWith('.project.json'))) {
  const project = loadProjectFile(join(root, 'examples', f));
  const issues = validateProject(project, registry);
  if (!issues.length) {
    try {
      new Simulation(registry, project); // compila programas de CLP
    } catch (e) {
      issues.push((e as Error).message);
    }
  }
  if (issues.length) {
    failed = true;
    console.error(`✗ ${f}\n  - ${issues.join('\n  - ')}`);
  } else console.log(`✓ projeto ${f}`);
}
process.exit(failed ? 1 : 0);
