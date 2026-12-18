/**
 * Projetos salvos neste navegador: lista, abrir, salvar, renomear, duplicar, excluir e migração
 * do autosave antigo (localStorage). Lógica pura sobre um `StorageBackend` (IndexedDB no app,
 * localStorage como fallback, memória nos testes) — sem DOM aqui.
 */
import type { Project } from '@quadrolab/core';

/** Chave do autosave único das versões anteriores (lido uma vez na migração; mantido como cópia). */
export const LEGACY_PROJECT_KEY = 'quadrolab:project:v1';

/** Resumo de um projeto salvo (o que a lista mostra, sem carregar o projeto inteiro). */
export interface ProjectSummary {
  id: string;
  name: string;
  /** ms desde a época (Date.now()). */
  createdAt: number;
  updatedAt: number;
  components: number;
}

export interface StorageBackend {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory';
  listSummaries(): Promise<ProjectSummary[]>;
  getProject(id: string): Promise<Project | undefined>;
  /** Grava resumo e projeto juntos (atômico no IndexedDB). */
  putProject(summary: ProjectSummary, project: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;
  getMeta(key: string): Promise<string | undefined>;
  setMeta(key: string, value: string | undefined): Promise<void>;
}

export const META_CURRENT = 'currentId';
export const META_LEGACY_MIGRATED = 'legacyMigrated';

export interface RepositoryOptions {
  now?: () => number;
  newId?: () => string;
}

export function newProjectId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function summarize(id: string, project: Project, createdAt: number, updatedAt: number): ProjectSummary {
  return { id, name: project.name || 'Sem nome', createdAt, updatedAt, components: project.components?.length ?? 0 };
}

/** Nome livre para uma cópia: "X (cópia)", "X (cópia 2)"… */
export function copyName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = `${name} (cópia)`;
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${name} (cópia ${n})`)) n++;
  return `${name} (cópia ${n})`;
}

export class ProjectRepository {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(readonly backend: StorageBackend, opts: RepositoryOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.newId = opts.newId ?? newProjectId;
  }

  /** Mais recentes primeiro. */
  async list(): Promise<ProjectSummary[]> {
    const all = await this.backend.listSummaries();
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  load(id: string): Promise<Project | undefined> {
    return this.backend.getProject(id);
  }

  /** Cria um projeto salvo novo e retorna o id. */
  async create(project: Project): Promise<string> {
    const id = this.newId();
    const t = this.now();
    await this.backend.putProject(summarize(id, project, t, t), project);
    return id;
  }

  /** Salva (cria se não existir) mantendo a data de criação. */
  async save(id: string, project: Project): Promise<ProjectSummary> {
    const prev = (await this.backend.listSummaries()).find((s) => s.id === id);
    const t = this.now();
    const s = summarize(id, project, prev?.createdAt ?? t, t);
    await this.backend.putProject(s, project);
    return s;
  }

  async rename(id: string, name: string): Promise<Project | undefined> {
    const p = await this.backend.getProject(id);
    if (!p) return undefined;
    const next = { ...p, name };
    await this.save(id, next);
    return next;
  }

  /** Copia um projeto salvo; retorna o id da cópia. */
  async duplicate(id: string): Promise<string | undefined> {
    const p = await this.backend.getProject(id);
    if (!p) return undefined;
    const names = (await this.backend.listSummaries()).map((s) => s.name);
    return this.create({ ...structuredClone(p), name: copyName(p.name, names) });
  }

  async remove(id: string): Promise<void> {
    await this.backend.deleteProject(id);
    if ((await this.backend.getMeta(META_CURRENT)) === id) await this.backend.setMeta(META_CURRENT, undefined);
  }

  async currentId(): Promise<string | undefined> {
    return this.backend.getMeta(META_CURRENT);
  }

  setCurrent(id: string | undefined): Promise<void> {
    return this.backend.setMeta(META_CURRENT, id);
  }

  /** Projeto aberto por último (usado também pelas janelas da IHM e do CLP). */
  async loadCurrent(): Promise<{ id: string; project: Project } | undefined> {
    const id = await this.currentId();
    if (!id) return undefined;
    const project = await this.backend.getProject(id);
    return project ? { id, project } : undefined;
  }

  /**
   * Traz o autosave único das versões anteriores (localStorage) para a lista, uma única vez.
   * A chave antiga não é apagada (fica como cópia de segurança). Retorna o id criado, se houve migração.
   */
  async migrateLegacy(storage: Pick<Storage, 'getItem'> | undefined): Promise<string | undefined> {
    if ((await this.backend.getMeta(META_LEGACY_MIGRATED)) === '1') return undefined;
    let raw: string | null = null;
    try {
      raw = storage?.getItem(LEGACY_PROJECT_KEY) ?? null;
    } catch {
      raw = null;
    }
    let id: string | undefined;
    if (raw) {
      try {
        const p = JSON.parse(raw) as Project;
        if (p && typeof p === 'object' && Array.isArray(p.components) && Array.isArray(p.wires)) {
          id = await this.create(p);
          if (!(await this.currentId())) await this.setCurrent(id);
        }
      } catch {
        /* JSON corrompido: deixa a chave antiga como está */
      }
    }
    await this.backend.setMeta(META_LEGACY_MIGRATED, '1');
    return id;
  }

  /**
   * Na abertura do app: migra o autosave antigo e devolve o projeto atual.
   * Sem projeto salvo, devolve `fallback()` ainda não salvo (id indefinido).
   */
  async bootstrap(storage: Pick<Storage, 'getItem'> | undefined, fallback: () => Project): Promise<{ id?: string; project: Project }> {
    await this.migrateLegacy(storage);
    const cur = await this.loadCurrent();
    if (cur) return cur;
    // atual apagado/inexistente: o mais recente da lista
    const [latest] = await this.list();
    if (latest) {
      const project = await this.load(latest.id);
      if (project) {
        await this.setCurrent(latest.id);
        return { id: latest.id, project };
      }
    }
    return { project: fallback() };
  }
}

/** Backend em memória (testes e último recurso quando não há armazenamento algum). */
export class MemoryBackend implements StorageBackend {
  readonly kind = 'memory' as const;
  private summaries = new Map<string, ProjectSummary>();
  private data = new Map<string, Project>();
  private meta = new Map<string, string>();
  async listSummaries() {
    return [...this.summaries.values()].map((s) => ({ ...s }));
  }
  async getProject(id: string) {
    const p = this.data.get(id);
    return p ? structuredClone(p) : undefined;
  }
  async putProject(summary: ProjectSummary, project: Project) {
    this.summaries.set(summary.id, { ...summary });
    this.data.set(summary.id, structuredClone(project));
  }
  async deleteProject(id: string) {
    this.summaries.delete(id);
    this.data.delete(id);
  }
  async getMeta(key: string) {
    return this.meta.get(key);
  }
  async setMeta(key: string, value: string | undefined) {
    if (value === undefined) this.meta.delete(key);
    else this.meta.set(key, value);
  }
}

/**
 * Fallback quando o IndexedDB não está disponível (ex.: alguns modos privados): mesma lista,
 * guardada no localStorage (limite de ~5 MB do navegador).
 */
export class LocalStorageBackend implements StorageBackend {
  readonly kind = 'localstorage' as const;
  static readonly INDEX = 'quadrolab:projects:index';
  static readonly DATA = (id: string) => `quadrolab:projects:data:${id}`;
  static readonly META = (key: string) => `quadrolab:projects:meta:${key}`;

  constructor(private readonly storage: Storage) {}

  private readIndex(): ProjectSummary[] {
    try {
      const v = JSON.parse(this.storage.getItem(LocalStorageBackend.INDEX) ?? '[]');
      return Array.isArray(v) ? (v as ProjectSummary[]) : [];
    } catch {
      return [];
    }
  }
  async listSummaries() {
    return this.readIndex();
  }
  async getProject(id: string) {
    const raw = this.storage.getItem(LocalStorageBackend.DATA(id));
    return raw ? (JSON.parse(raw) as Project) : undefined;
  }
  async putProject(summary: ProjectSummary, project: Project) {
    // dados primeiro: se estourar a cota, o índice fica como estava
    this.storage.setItem(LocalStorageBackend.DATA(summary.id), JSON.stringify(project));
    const idx = this.readIndex().filter((s) => s.id !== summary.id);
    idx.push(summary);
    this.storage.setItem(LocalStorageBackend.INDEX, JSON.stringify(idx));
  }
  async deleteProject(id: string) {
    this.storage.removeItem(LocalStorageBackend.DATA(id));
    this.storage.setItem(LocalStorageBackend.INDEX, JSON.stringify(this.readIndex().filter((s) => s.id !== id)));
  }
  async getMeta(key: string) {
    return this.storage.getItem(LocalStorageBackend.META(key)) ?? undefined;
  }
  async setMeta(key: string, value: string | undefined) {
    if (value === undefined) this.storage.removeItem(LocalStorageBackend.META(key));
    else this.storage.setItem(LocalStorageBackend.META(key), value);
  }
}
