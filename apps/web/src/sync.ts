/**
 * Sincronização entre a janela principal (que roda a simulação) e as janelas auxiliares
 * (IHM em #hmi, editor do CLP em #plc=<tag>) via BroadcastChannel, na mesma origem.
 */
import type { HmiConfig, PlcProgram, Project } from '@quadrolab/core';
import type { PlcMemorySnapshot } from '@quadrolab/plc';

export const PROJECT_KEY = 'quadrolab:project:v1';
export const CHANNEL = 'quadrolab';
/** Rascunho do editor levado do modal para a janela própria (lido uma vez). */
export const plcDraftKey = (tag: string) => `quadrolab:plc-draft:${tag}`;

export type ChannelMsg =
  // projeto atual (principal → auxiliares) e pedido dele (auxiliar → principal)
  | { t: 'project'; project: Project }
  | { t: 'hello-hmi' }
  | { t: 'hello-plc'; tag: string }
  // IHM editou as telas
  | { t: 'hmi'; hmi: HmiConfig }
  // memória ao vivo dos CLPs (principal → editores), ~5 Hz enquanto simula
  | { t: 'plc-live'; running: boolean; plc: Record<string, PlcMemorySnapshot> }
  // editor em janela pede para aplicar; a principal confirma
  | { t: 'plc-apply'; tag: string; program: PlcProgram; nonce: string }
  | { t: 'plc-applied'; tag: string; nonce: string; online: boolean };

export function loadSavedProject(): Project | undefined {
  try {
    const s = localStorage.getItem(PROJECT_KEY);
    return s ? (JSON.parse(s) as Project) : undefined;
  } catch {
    return undefined;
  }
}
