import { useCallback, useEffect, useRef, useState } from 'react';
import { PROJECT_FORMAT_VERSION, type Project } from '@quadrolab/core';
import { examples } from './catalog';

const STORAGE_KEY = 'quadrolab:project:v1';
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

function initial(): Project {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as Project;
  } catch {
    /* armazenamento indisponível */
  }
  return structuredClone(examples.find((e) => e.file === 'partida-direta-trifasica')?.project ?? emptyProject());
}

export interface ProjectStore {
  project: Project;
  /** Altera o projeto registrando histórico (desfazer). */
  update(fn: (draft: Project) => void): void;
  /** Substitui o projeto inteiro (abrir/importar). */
  replace(p: Project): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: string;
}

export function useProjectStore(): ProjectStore {
  const [project, setProject] = useState<Project>(initial);
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  const [, force] = useState(0);
  const [saveStatus, setSaveStatus] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
        setSaveStatus('Salvo neste navegador');
      } catch {
        setSaveStatus('Armazenamento indisponível');
      }
    }, 300);
    return () => clearTimeout(t);
  }, [project]);

  const update = useCallback((fn: (draft: Project) => void) => {
    setProject((prev) => {
      const next = structuredClone(prev);
      fn(next);
      past.current.push(prev);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
      future.current = [];
      return next;
    });
    force((x) => x + 1);
  }, []);

  const replace = useCallback((p: Project) => {
    setProject((prev) => {
      past.current.push(prev);
      future.current = [];
      return structuredClone(p);
    });
    force((x) => x + 1);
  }, []);

  const undo = useCallback(() => {
    setProject((cur) => {
      const prev = past.current.pop();
      if (!prev) return cur;
      future.current.push(cur);
      return prev;
    });
    force((x) => x + 1);
  }, []);

  const redo = useCallback(() => {
    setProject((cur) => {
      const next = future.current.pop();
      if (!next) return cur;
      past.current.push(cur);
      return next;
    });
    force((x) => x + 1);
  }, []);

  return { project, update, replace, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, saveStatus };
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
