/**
 * Utilitários só para Node (testes, CLI, bridge Modbus). A web usa import.meta.glob.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ComponentRegistry } from './registry';
import type { Project } from './types';

/** Lê components/<id>/manifest.json. Se existir docs.md e o manifesto não tiver documentation, anexa. */
export function loadManifestsFromDir(dir: string): unknown[] {
  const root = resolve(dir);
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'manifest.json')))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => {
      const manifest = JSON.parse(readFileSync(join(root, d.name, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      const docs = join(root, d.name, 'docs.md');
      if (!manifest.documentation && existsSync(docs)) manifest.documentation = readFileSync(docs, 'utf8');
      return manifest;
    });
}

export function createRegistryFromDir(dir: string): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerAll(loadManifestsFromDir(dir));
  return registry;
}

export function loadProjectFile(path: string): Project {
  return JSON.parse(readFileSync(resolve(path), 'utf8')) as Project;
}
