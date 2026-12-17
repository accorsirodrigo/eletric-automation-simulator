import { PROJECT_FORMAT_VERSION, importPrototypeV05, validateProject, type Project, type V05Model } from '@quadrolab/core';
import { registry } from './catalog';

export interface ImportResult {
  project?: Project;
  warnings: string[];
  errors: string[];
}

/** Aceita projeto 1.0 ou JSON exportado pelo protótipo v0.5 (detectado automaticamente). */
export function parseProjectFile(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { warnings: [], errors: ['Arquivo não é um JSON válido.'] };
  }
  const obj = data as Record<string, unknown>;
  let project: Project;
  let warnings: string[] = [];
  if (obj && obj.formatVersion === PROJECT_FORMAT_VERSION) {
    project = data as Project;
  } else if (obj && Array.isArray(obj.components) && Array.isArray(obj.wires) && (obj.wires as { a?: unknown }[]).every((w) => typeof w.a === 'string')) {
    const r = importPrototypeV05(data as V05Model);
    project = r.project;
    warnings = ['Projeto do protótipo v0.5 convertido.', ...r.warnings];
  } else {
    return { warnings: [], errors: ['Formato não reconhecido (esperado projeto QuadroLab 1.0 ou exportação do v0.5).'] };
  }
  const errors = validateProject(project, registry);
  return errors.length ? { warnings, errors } : { project, warnings, errors: [] };
}

export function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'projeto'}.project.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
