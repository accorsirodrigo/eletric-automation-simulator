import { useEffect, type ReactNode } from 'react';

export function Modal(p: { title: string; kicker?: string; wide?: boolean; onClose(): void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [p]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className={`modal ${p.wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={p.title}>
        <header>
          <div>
            {p.kicker && <div className="kicker">{p.kicker}</div>}
            <h2>{p.title}</h2>
          </div>
          <button className="ghost" onClick={p.onClose}>
            Fechar ✕
          </button>
        </header>
        <div className="modal-body">{p.children}</div>
        {p.footer && <footer>{p.footer}</footer>}
      </div>
    </div>
  );
}
