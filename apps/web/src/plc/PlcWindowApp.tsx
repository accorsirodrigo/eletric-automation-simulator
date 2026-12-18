/**
 * Editor do CLP numa janela própria (#plc=<tag>). A simulação continua na janela principal:
 * esta janela recebe o projeto e a memória ao vivo pelo BroadcastChannel e devolve o
 * programa aplicado, que a principal grava no projeto (e carrega no CLP se estiver simulando).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { resolvePlcSystems, type PlcProgram, type Project } from '@quadrolab/core';
import type { PlcMemorySnapshot } from '@quadrolab/plc';
import { registry } from '../catalog';
import { PlcEditor } from '../components/PlcEditor';
import { CHANNEL, loadSavedProject, plcDraftKey, type ChannelMsg } from '../sync';

/** Rascunho trazido do modal: lido uma vez e apagado. */
function takeDraft(tag: string): PlcProgram | undefined {
  try {
    const raw = localStorage.getItem(plcDraftKey(tag));
    if (!raw) return undefined;
    localStorage.removeItem(plcDraftKey(tag));
    return JSON.parse(raw) as PlcProgram;
  } catch {
    return undefined;
  }
}

export function PlcWindowApp({ tag }: { tag: string }) {
  const [project, setProject] = useState<Project | undefined>();
  const [live, setLive] = useState<{ running: boolean; plc: Record<string, PlcMemorySnapshot> }>({ running: false, plc: {} });
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<{ text: string; kind: 'ok' | 'error' }>();
  const [draft] = useState(() => takeDraft(tag));
  const channel = useRef<BroadcastChannel>(undefined);
  const pending = useRef<{ nonce: string; timer: ReturnType<typeof setTimeout> }>(undefined);

  useEffect(() => {
    document.title = `${tag} · Programa — QuadroLab`;
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.t === 'project') {
        setProject(m.project);
        setConnected(true);
      } else if (m.t === 'plc-live') {
        setLive({ running: m.running, plc: m.plc });
        setConnected(true);
      } else if (m.t === 'plc-applied' && m.tag === tag && pending.current?.nonce === m.nonce) {
        clearTimeout(pending.current.timer);
        pending.current = undefined;
        setStatus({ text: m.online ? 'Aplicado no CLP (online).' : 'Programa salvo no projeto.', kind: 'ok' });
      }
    };
    ch.postMessage({ t: 'hello-plc', tag } satisfies ChannelMsg);
    // sem a janela principal: último projeto salvo (a mensagem ao vivo tem prioridade)
    let alive = true;
    void loadSavedProject().then((saved) => {
      if (alive && saved) setProject((cur) => cur ?? saved.project);
    });
    return () => {
      alive = false;
      ch.close();
    };
  }, [tag]);

  // limpa a mensagem de sucesso depois de alguns segundos
  useEffect(() => {
    if (status?.kind !== 'ok') return;
    const t = setTimeout(() => setStatus(undefined), 4000);
    return () => clearTimeout(t);
  }, [status]);

  const behavior = useMemo(() => (project ? resolvePlcSystems(project, registry).systems.get(tag)?.behavior : undefined), [project, tag]);
  const component = project?.components.find((c) => c.id === tag);

  const apply = (program: PlcProgram) => {
    const nonce = Math.random().toString(36).slice(2);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = {
      nonce,
      // sem resposta: a janela principal foi fechada ou recarregada
      timer: setTimeout(() => {
        pending.current = undefined;
        setStatus({ text: 'A janela principal do QuadroLab não respondeu. Ela está aberta?', kind: 'error' });
      }, 1500),
    };
    setStatus(undefined);
    channel.current?.postMessage({ t: 'plc-apply', tag, program, nonce } satisfies ChannelMsg);
  };

  if (!project || !component || !behavior) {
    return (
      <div className="hmi-empty">
        <h1>{tag} · Programa</h1>
        <p>
          {!project
            ? 'Nenhum projeto aberto. Abra o QuadroLab nesta mesma origem.'
            : connected || component
              ? `O projeto atual não tem um CLP chamado "${tag}".`
              : 'Aguardando a janela principal do QuadroLab…'}
        </p>
        <button onClick={() => window.close()}>Fechar janela</button>
      </div>
    );
  }

  return (
    <PlcEditor
      key={tag}
      mode="window"
      tag={tag}
      behavior={behavior}
      program={component.program}
      draft={draft}
      running={live.running}
      mem={live.plc[tag]}
      status={status}
      onApply={apply}
      onClose={() => window.close()}
    />
  );
}
