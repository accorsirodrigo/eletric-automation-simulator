import { useCallback, useEffect, useState } from 'react';
import type { Project } from '@quadrolab/core';
import type { ProjectRepository, ProjectSummary } from '../persistence/repository';
import { Modal } from './Modal';

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const STORAGE_LABEL: Record<ProjectRepository['backend']['kind'], string> = {
  indexeddb: 'Salvos neste navegador (IndexedDB).',
  localstorage: 'Salvos neste navegador (localStorage — limite de ~5 MB; IndexedDB indisponível).',
  memory: 'Armazenamento indisponível neste navegador: os projetos se perdem ao fechar. Use Exportar.',
};

/** Lista dos projetos salvos: abrir, renomear, duplicar e excluir. */
export function ProjectsDialog(p: {
  repo: ProjectRepository;
  currentId: string | undefined;
  /** Nome atual do projeto aberto (pode estar à frente do salvo). */
  currentName: string;
  disabled: boolean;
  onOpen(id: string, project: Project): void;
  onRenameCurrent(name: string): void;
  /** O projeto aberto foi excluído. */
  onDeletedCurrent(next: { id: string; project: Project } | undefined): void;
  onError(msg: string): void;
  onClose(): void;
}) {
  const { repo, onError } = p;
  const [items, setItems] = useState<ProjectSummary[]>();
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [confirmDelete, setConfirmDelete] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setItems(await repo.list());
    } catch {
      onError('Não foi possível ler os projetos salvos.');
      setItems([]);
    }
  }, [repo, onError]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = async (id: string) => {
    const project = await repo.load(id);
    if (!project) return onError('Projeto não encontrado.');
    p.onOpen(id, project);
  };

  const commitRename = async () => {
    if (!editing) return;
    const name = editing.name.trim();
    setEditing(undefined);
    if (!name) return;
    if (editing.id === p.currentId) p.onRenameCurrent(name);
    else await repo.rename(editing.id, name);
    // o projeto aberto é salvo pelo autosave; mostra o nome novo já
    setItems((list) => list?.map((s) => (s.id === editing.id ? { ...s, name } : s)));
    if (editing.id !== p.currentId) void refresh();
  };

  const duplicate = async (id: string) => {
    await repo.duplicate(id);
    void refresh();
  };

  const remove = async (id: string) => {
    setConfirmDelete(undefined);
    await repo.remove(id);
    if (id === p.currentId) {
      const [next] = (await repo.list()).filter((s) => s.id !== id);
      const project = next ? await repo.load(next.id) : undefined;
      p.onDeletedCurrent(next && project ? { id: next.id, project } : undefined);
    }
    void refresh();
  };

  return (
    <Modal title="Projetos" kicker="Neste navegador" onClose={p.onClose}>
      <p className="muted small">{STORAGE_LABEL[repo.backend.kind]} Para levar a outro computador, use <b>Exportar</b>.</p>
      {!items ? (
        <p className="muted">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="muted">Nenhum projeto salvo ainda. Um exemplo ou quadro novo entra na lista quando você o altera.</p>
      ) : (
        <ul className="project-list">
          {items.map((s) => {
            const current = s.id === p.currentId;
            return (
              <li key={s.id} className={current ? 'current' : ''} data-project-id={s.id}>
                <div className="project-info">
                  {editing?.id === s.id ? (
                    <input
                      autoFocus
                      value={editing.name}
                      aria-label="Novo nome"
                      onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditing(undefined);
                        }
                      }}
                      onBlur={() => void commitRename()}
                    />
                  ) : (
                    <b className="project-title">{current ? p.currentName : s.name}</b>
                  )}
                  <span className="muted small">
                    {current ? 'aberto · ' : ''}
                    {s.components} componente(s) · alterado {fmt.format(s.updatedAt)}
                  </span>
                </div>
                <div className="project-actions">
                  {confirmDelete === s.id ? (
                    <>
                      <span className="small">Excluir de vez?</span>
                      <button className="danger" onClick={() => void remove(s.id)}>Excluir</button>
                      <button onClick={() => setConfirmDelete(undefined)}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      <button className="primary" disabled={current || p.disabled} onClick={() => void open(s.id)}>Abrir</button>
                      <button disabled={p.disabled} onClick={() => setEditing({ id: s.id, name: current ? p.currentName : s.name })}>Renomear</button>
                      <button onClick={() => void duplicate(s.id)}>Duplicar</button>
                      <button disabled={p.disabled && current} onClick={() => setConfirmDelete(s.id)} title="Excluir este projeto">Excluir</button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
