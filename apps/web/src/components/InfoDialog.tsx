import { marked } from 'marked';
import { useMemo } from 'react';
import { manifestOf } from '../catalog';
import { Modal } from './Modal';

export function InfoDialog({ type, tag, onClose }: { type: string; tag?: string; onClose(): void }) {
  const m = manifestOf(type);
  const html = useMemo(() => marked.parse(m.documentation ?? m.description ?? '', { async: false }) as string, [m]);
  return (
    <Modal title={tag ? `${tag} · ${m.name}` : m.name} kicker={`${m.category} · ${m.id} v${m.version}`} onClose={onClose}>
      <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
      <details className="manifest-raw">
        <summary>Manifesto (JSON)</summary>
        <pre>{JSON.stringify({ ...m, documentation: m.documentation ? '…' : undefined }, null, 2)}</pre>
      </details>
    </Modal>
  );
}
