/**
 * Backend IndexedDB dos projetos salvos (sem dependência: API nativa embrulhada em Promises).
 *
 * Banco `quadrolab` (versão 1):
 * - `projects`    — resumo de cada projeto (keyPath `id`): nome, datas, nº de componentes. É o que a lista lê.
 * - `projectData` — o projeto completo (chave = id).
 * - `meta`        — chave/valor (projeto atual, migração feita).
 */
import type { Project } from '@quadrolab/core';
import { LocalStorageBackend, MemoryBackend, ProjectRepository, type ProjectSummary, type StorageBackend } from './repository';

const DB_NAME = 'quadrolab';
const DB_VERSION = 1;
const S_SUMMARY = 'projects';
const S_DATA = 'projectData';
const S_META = 'meta';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transação abortada'));
  });
}

export function openDatabase(factory: IDBFactory = indexedDB, timeoutMs = 4000): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let r: IDBOpenDBRequest;
    try {
      r = factory.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    // alguns navegadores em modo privado deixam o open pendurado
    const t = setTimeout(() => reject(new Error('IndexedDB não respondeu')), timeoutMs);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(S_SUMMARY)) db.createObjectStore(S_SUMMARY, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(S_DATA)) db.createObjectStore(S_DATA);
      if (!db.objectStoreNames.contains(S_META)) db.createObjectStore(S_META);
    };
    r.onsuccess = () => {
      clearTimeout(t);
      const db = r.result;
      // outra aba com versão nova do app pede upgrade: libera a conexão
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = () => {
      clearTimeout(t);
      reject(r.error);
    };
    r.onblocked = () => {
      /* espera a outra aba liberar; o timeout cobre o pior caso */
    };
  });
}

export class IdbBackend implements StorageBackend {
  readonly kind = 'indexeddb' as const;
  constructor(private readonly db: IDBDatabase) {}

  async listSummaries(): Promise<ProjectSummary[]> {
    return req(this.db.transaction(S_SUMMARY).objectStore(S_SUMMARY).getAll() as IDBRequest<ProjectSummary[]>);
  }
  async getProject(id: string): Promise<Project | undefined> {
    return req(this.db.transaction(S_DATA).objectStore(S_DATA).get(id) as IDBRequest<Project | undefined>);
  }
  async putProject(summary: ProjectSummary, project: Project): Promise<void> {
    const tx = this.db.transaction([S_SUMMARY, S_DATA], 'readwrite');
    tx.objectStore(S_SUMMARY).put(summary);
    tx.objectStore(S_DATA).put(project, summary.id);
    await done(tx);
  }
  async deleteProject(id: string): Promise<void> {
    const tx = this.db.transaction([S_SUMMARY, S_DATA], 'readwrite');
    tx.objectStore(S_SUMMARY).delete(id);
    tx.objectStore(S_DATA).delete(id);
    await done(tx);
  }
  async getMeta(key: string): Promise<string | undefined> {
    return req(this.db.transaction(S_META).objectStore(S_META).get(key) as IDBRequest<string | undefined>);
  }
  async setMeta(key: string, value: string | undefined): Promise<void> {
    const tx = this.db.transaction(S_META, 'readwrite');
    if (value === undefined) tx.objectStore(S_META).delete(key);
    else tx.objectStore(S_META).put(value, key);
    await done(tx);
  }
}

function safeLocalStorage(): Storage | undefined {
  try {
    const s = globalThis.localStorage;
    const k = 'quadrolab:probe';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return undefined;
  }
}

let repoPromise: Promise<ProjectRepository> | undefined;

/**
 * Repositório compartilhado da janela: IndexedDB; se indisponível, localStorage; em último caso, memória
 * (o projeto não sobrevive ao recarregar). `?storage=localstorage` força o fallback (testes/diagnóstico).
 */
export function getRepository(): Promise<ProjectRepository> {
  repoPromise ??= (async () => {
    const forceLs = typeof location !== 'undefined' && new URLSearchParams(location.search).get('storage') === 'localstorage';
    if (!forceLs && typeof indexedDB !== 'undefined') {
      try {
        return new ProjectRepository(new IdbBackend(await openDatabase()));
      } catch (e) {
        console.warn('IndexedDB indisponível, usando localStorage.', e);
      }
    }
    const ls = safeLocalStorage();
    return new ProjectRepository(ls ? new LocalStorageBackend(ls) : new MemoryBackend());
  })();
  return repoPromise;
}

export function legacyStorage(): Storage | undefined {
  return safeLocalStorage();
}
