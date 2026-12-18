import { useCallback, useEffect, useRef, useState } from 'react';
import { PROJECT_FORMAT_VERSION, type Project } from '@quadrolab/core';
import { examples } from './catalog';
import { newProjectId, type ProjectRepository, type StorageBackend } from './persistence/repository';

const HISTORY_LIMIT = 80;

export function emptyProject(): Project {
  return {
    formatVersion: PROJECT_FORMAT_VERSION,
    name: 'Novo quadro',
    board: { widthMm: 1300, heightMm: 820, rails: [151, 406, 648].map((y, i) => ({ id: `rail-${i + 1}`, x: 22, y, length: 1228, orientation: 'h' as const })) },
    components: [],
    wires: [],
  };
}

/** Projeto mostrado na primeira visita (nada salvo ainda). */
export function welcomeProject(): Project {
  return structuredClone(examples.find((e) => e.file === 'partida-direta-trifasica')?.project ?? emptyProject());
}

export interface ProjectStore {
  project: Project;
  /** Id do projeto salvo; indefinido enquanto um exemplo/quadro novo não foi alterado. */
  projectId: string | undefined;
  /** Altera o projeto registrando histórico (desfazer). */
  update(fn: (draft: Project) => void): void;
  /**
   * Troca o projeto aberto (lista de projetos, exemplo, novo, arquivo). Zera o histórico.
   * Sem `id`, o projeto só ganha lugar na lista quando for alterado — ou já, com `persist`.
   */
  load(id: string | undefined, p: Project, opts?: { persist?: boolean }): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: string;
  /** Tipo de armazenamento em uso. */
  storageKind: StorageBackend['kind'];
}

export function useProjectStore(repo: ProjectRepository, initial: { id?: string; project: Project }): ProjectStore {
  const [project, setProject] = useState<Project>(initial.project);
  const [projectId, setProjectId] = useState<string | undefined>(initial.id);
  const idRef = useRef<string | undefined>(initial.id);
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  // só salva depois de uma alteração (abrir exemplo/novo não cria entrada na lista)
  const dirty = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [, force] = useState(0);
  const [saveStatus, setSaveStatus] = useState(initial.id ? savedLabel(repo) : '');

  const persist = useCallback(
    (p: Project) => {
      let id = idRef.current;
      if (!id) {
        id = newProjectId();
        idRef.current = id;
        setProjectId(id);
      }
      const target = id;
      // gravações em fila: a última sempre vence
      queue.current = queue.current
        .then(async () => {
          await repo.save(target, p);
          await repo.setCurrent(target);
          setSaveStatus(savedLabel(repo));
        })
        .catch((e: unknown) => {
          console.error(e);
          setSaveStatus(e instanceof DOMException && e.name === 'QuotaExceededError' ? 'Sem espaço para salvar neste navegador' : 'Não foi possível salvar');
        });
    },
    [repo],
  );

  const latest = useRef(project);
  latest.current = project;
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => {
      dirty.current = false;
      persist(project);
    }, 300);
    return () => clearTimeout(t);
  }, [project, persist]);

  // aba escondida/fechando: grava o que estiver pendente
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden' && dirty.current) {
        dirty.current = false;
        persist(latest.current);
      }
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, [persist]);

  const update = useCallback((fn: (draft: Project) => void) => {
    setProject((prev) => {
      const next = structuredClone(prev);
      fn(next);
      past.current.push(prev);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
      future.current = [];
      return next;
    });
    dirty.current = true;
    force((x) => x + 1);
  }, []);

  const load = useCallback(
    (id: string | undefined, p: Project, opts?: { persist?: boolean }) => {
      const next = structuredClone(p);
      past.current = [];
      future.current = [];
      dirty.current = false;
      idRef.current = id;
      setProjectId(id);
      setProject(next);
      if (id) {
        void repo.setCurrent(id).catch(() => undefined);
        setSaveStatus(savedLabel(repo));
      } else if (opts?.persist) {
        persist(next);
      } else {
        setSaveStatus('Não salvo — será salvo ao editar');
      }
      force((x) => x + 1);
    },
    [repo, persist],
  );

  const undo = useCallback(() => {
    setProject((cur) => {
      const prev = past.current.pop();
      if (!prev) return cur;
      future.current.push(cur);
      return prev;
    });
    dirty.current = true;
    force((x) => x + 1);
  }, []);

  const redo = useCallback(() => {
    setProject((cur) => {
      const next = future.current.pop();
      if (!next) return cur;
      past.current.push(cur);
      return next;
    });
    dirty.current = true;
    force((x) => x + 1);
  }, []);

  return {
    project,
    projectId,
    update,
    load,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    saveStatus,
    storageKind: repo.backend.kind,
  };
}

function savedLabel(repo: ProjectRepository): string {
  return repo.backend.kind === 'memory' ? 'Armazenamento indisponível — exporte para não perder' : 'Salvo neste navegador';
}

/** Próxima tag livre para um prefixo (K1, K2...). */
export function nextTag(project: Project, prefix: string): string {
  let n = 1;
  while (project.components.some((c) => c.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}
