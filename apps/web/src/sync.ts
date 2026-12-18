/**
 * Sincronização entre a janela principal (que roda a simulação) e as janelas auxiliares
 * (IHM em #hmi, editor do CLP em #plc=<tag>) via BroadcastChannel, na mesma origem.
 */
import type { HmiConfig, PlcProgram, Project } from '@quadrolab/core';
import type { PlcMemorySnapshot } from '@quadrolab/plc';
import { getRepository } from './persistence/idb';

export const CHANNEL = 'quadrolab';
/** Rascunho do editor levado do modal para a janela própria (lido uma vez). */
export const plcDraftKey = (tag: string) => `quadrolab:plc-draft:${tag}`;

export type ChannelMsg =
  // projeto atual (principal → auxiliares) e pedido dele (auxiliar → principal)
  | { t: 'project'; project: Project; id?: string }
  | { t: 'hello-hmi' }
  | { t: 'hello-plc'; tag: string }
  // IHM editou as telas
  | { t: 'hmi'; hmi: HmiConfig }
  // memória ao vivo dos CLPs (principal → editores), ~5 Hz enquanto simula
  | { t: 'plc-live'; running: boolean; plc: Record<string, PlcMemorySnapshot> }
  // editor em janela pede para aplicar; a principal confirma
  | { t: 'plc-apply'; tag: string; program: PlcProgram; nonce: string }
  | { t: 'plc-applied'; tag: string; nonce: string; online: boolean };

/**
 * Projeto aberto por último na janela principal, lido do armazenamento (IndexedDB ou fallback).
 * As janelas auxiliares usam isto para abrir mesmo sem a principal; com ela aberta, o
 * BroadcastChannel entrega a versão ao vivo logo em seguida.
 */
export async function loadSavedProject(): Promise<{ id: string; project: Project } | undefined> {
  try {
    return await (await getRepository()).loadCurrent();
  } catch {
    return undefined;
  }
}

/** Grava o projeto atual (usado pela IHM quando edita as telas). */
export async function saveProject(id: string, project: Project): Promise<void> {
  try {
    await (await getRepository()).save(id, project);
  } catch {
    /* sem armazenamento: a principal, se aberta, salva ao receber a mensagem */
  }
}
