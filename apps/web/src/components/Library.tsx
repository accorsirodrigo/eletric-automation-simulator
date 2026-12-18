import { useMemo, useState } from 'react';
import { registry } from '../catalog';

interface Props {
  disabled: boolean;
  onAdd(type: string): void;
  onInfo(type: string): void;
  /** Recolhe o menu inteiro (desktop). Ausente = sem o botão. */
  onCollapse?(): void;
}

// seções recolhidas, guardadas neste navegador
const CLOSED_KEY = 'quadrolab:library:closed';
function loadClosed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function Library({ disabled, onAdd, onInfo, onCollapse }: Props) {
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState(loadClosed);
  const searching = q.trim() !== '';
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = registry.list().filter((m) => !needle || `${m.name} ${m.category} ${m.id} ${m.prefix}`.toLowerCase().includes(needle));
    const map = new Map<string, typeof list>();
    for (const m of list) map.set(m.category, [...(map.get(m.category) ?? []), m]);
    return [...map.entries()];
  }, [q]);
  const allCats = useMemo(() => [...new Set(registry.list().map((m) => m.category))], []);

  const save = (next: Set<string>) => {
    setClosed(next);
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify([...next]));
    } catch {
      /* sem armazenamento */
    }
  };
  const toggle = (cat: string) => {
    const next = new Set(closed);
    if (next.has(cat)) next.delete(cat);
    else next.add(cat);
    save(next);
  };
  const allClosed = allCats.every((c) => closed.has(c));

  return (
    <div className="library">
      <div className="library-top">
        <input className="search" placeholder="Buscar componente…" value={q} onChange={(e) => setQ(e.target.value)} />
        {onCollapse && (
          <button className="icon-btn" onClick={onCollapse} title="Recolher o menu de componentes" aria-label="Recolher o menu de componentes">
            «
          </button>
        )}
      </div>
      <div className="library-tools">
        {disabled ? <span className="muted small">Pare a simulação para editar o quadro.</span> : <span />}
        {!searching && (
          <button className="link-btn" onClick={() => save(allClosed ? new Set() : new Set(allCats))}>
            {allClosed ? 'Expandir todas' : 'Recolher todas'}
          </button>
        )}
      </div>
      {groups.length === 0 && <p className="muted small">Nenhum componente encontrado.</p>}
      {groups.map(([cat, items]) => {
        // na busca, as seções com resultado ficam abertas
        const open = searching || !closed.has(cat);
        const id = `lib-sec-${cat.replace(/\W+/g, '-')}`;
        return (
          <section key={cat} className={open ? 'open' : 'closed'}>
            <h4>
              <button className="lib-section" aria-expanded={open} aria-controls={id} onClick={() => toggle(cat)} disabled={searching}>
                <span className="chev" aria-hidden>{open ? '▾' : '▸'}</span>
                <span className="grow">{cat}</span>
                <span className="lib-count">{items.length}</span>
              </button>
            </h4>
            {open && (
              <div id={id}>
                {items.map((m) => (
                  <div key={m.id} className="lib-item">
                    <button className="lib-add" disabled={disabled} onClick={() => onAdd(m.id)} title="Adicionar ao quadro">
                      <span className="lib-prefix" style={{ background: m.appearance?.bodyColor ?? '#64748b', color: textOn(m.appearance?.bodyColor ?? '#64748b') }}>
                        {m.prefix}
                      </span>
                      <span className="lib-text">
                        <span className="lib-name">{m.name}</span>
                        <span className="lib-sub">{m.terminals.map((t) => t.id).join(' · ')}</span>
                      </span>
                    </button>
                    <button className="icon-btn small" title="Informações" onClick={() => onInfo(m.id)}>
                      i
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
      <p className="muted small">
        {registry.list().length} componentes · cada um é um <code>manifest.json</code> em <code>components/</code>
      </p>
    </div>
  );
}

/** Texto claro ou escuro conforme a luminância do fundo. */
function textOn(hex: string): string {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#0b1220' : '#f1f5f9';
}
