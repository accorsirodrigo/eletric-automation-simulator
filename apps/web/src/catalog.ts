/**
 * Catálogo de componentes e exemplos lidos da raiz do monorepo em tempo de build.
 * Adicionar uma pasta em components/ = componente novo na biblioteca, sem tocar na UI.
 * Usado pela UI e pelo worker (sem DOM).
 */
import { ComponentRegistry, type ComponentManifest, type Project } from '@quadrolab/core';

const manifests = import.meta.glob('../../../components/*/manifest.json', { eager: true, import: 'default' });
const docs = import.meta.glob('../../../components/*/docs.md', { eager: true, query: '?raw', import: 'default' });
const exampleFiles = import.meta.glob('../../../examples/*.project.json', { eager: true, import: 'default' });

export const registry = new ComponentRegistry();
for (const [path, manifest] of Object.entries(manifests)) {
  const m = structuredClone(manifest) as ComponentManifest;
  const doc = docs[path.replace('manifest.json', 'docs.md')];
  if (!m.documentation && typeof doc === 'string') m.documentation = doc;
  registry.register(m);
}

export const examples: { file: string; project: Project }[] = Object.entries(exampleFiles)
  .map(([path, p]) => ({ file: path.split('/').pop()!.replace('.project.json', ''), project: p as Project }))
  .sort((a, b) => a.project.name.localeCompare(b.project.name));

export function manifestOf(type: string): ComponentManifest {
  return registry.get(type);
}
