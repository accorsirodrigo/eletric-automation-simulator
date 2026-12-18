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

function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Baixa o esquema elétrico: um SVG por folha A3 (`<projeto>.esquema-f1.svg`, …). Com várias
 * folhas, o navegador pode pedir permissão para downloads múltiplos.
 */
export function downloadSvgSheets(name: string, sheets: string[]) {
  sheets.forEach((svg, i) => {
    const file = sheets.length > 1 ? `${safeName(name)}.esquema-f${i + 1}.svg` : `${safeName(name)}.esquema.svg`;
    setTimeout(() => downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), file), i * 250);
  });
}

/** Baixa o esquema em DXF (bytes em Windows-1252, ver `encodeDxf`). */
export function downloadDxf(name: string, bytes: Uint8Array) {
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/dxf' }), `${safeName(name)}.esquema.dxf`);
}

/** Abre as folhas numa janela de impressão (A3 paisagem, uma folha por página) — use "Salvar como PDF". Retorna false se o navegador bloqueou a janela. */
export function printSvgSheets(title: string, sheets: string[]): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  const pages = sheets
    .map((svg) => `<div class="sheet">${svg.replace(/^<\?xml[^>]*\?>\s*/, '').replace(/ width="420mm" height="297mm"/, '')}</div>`)
    .join('');
  w.document.write(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')} — esquema</title>` +
      '<style>@page{size:A3 landscape;margin:0}html,body{margin:0;background:#fff}' +
      '.sheet{width:420mm;height:297mm;overflow:hidden;break-after:page;page-break-after:always}.sheet:last-child{break-after:auto;page-break-after:auto}' +
      '.sheet svg{display:block;width:100%;height:100%}</style></head><body>' +
      pages +
      '</body></html>',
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
