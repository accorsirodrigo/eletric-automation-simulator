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

function safeName(name: string) {
  return name.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'projeto';
}

/** Baixa o esquema elétrico como arquivo SVG. */
export function downloadSvg(name: string, svg: string) {
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${safeName(name)}.esquema.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Abre o esquema numa janela de impressão (A3 paisagem) — use "Salvar como PDF". Retorna false se o navegador bloqueou a janela. */
export function printSvg(title: string, svg: string): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  const body = svg.replace(/^<\?xml[^>]*\?>\s*/, '').replace(/ width="\d+" height="\d+"/, ' style="width:100%;height:auto"');
  w.document.write(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')} — esquema</title>` +
      `<style>@page{size:A3 landscape;margin:10mm}html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`,
  );
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
  return true;
}

export function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${safeName(name)}.project.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
