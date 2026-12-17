import { useMemo, useState } from 'react';
import { registry } from '../catalog';

interface Props {
  disabled: boolean;
  onAdd(type: string): void;
  onInfo(type: string): void;
}

export function Library({ disabled, onAdd, onInfo }: Props) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = registry.list().filter((m) => !needle || `${m.name} ${m.category} ${m.id} ${m.prefix}`.toLowerCase().includes(needle));
    const map = new Map<string, typeof list>();
    for (const m of list) map.set(m.category, [...(map.get(m.category) ?? []), m]);
    return [...map.entries()];
  }, [q]);

  return (
    <div className="library">
      <input className="search" placeholder="Buscar componente…" value={q} onChange={(e) => setQ(e.target.value)} />
      {disabled && <p className="muted small">Pare a simulação para editar o quadro.</p>}
      {groups.map(([cat, items]) => (
        <section key={cat}>
          <h4>{cat}</h4>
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
        </section>
      ))}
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
