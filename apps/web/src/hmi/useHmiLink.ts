/**
 * Conexão da janela de IHM com o bridge (papel "hmi") + polling das tags da tela atual.
 * Tudo passa por Modbus TCP de verdade: o bridge é só o cliente TCP que o navegador não pode ser.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HmiConfig, HmiScreen, HmiTag } from '@quadrolab/core';
import { decodeTag, encodeWrite, planReads, sliceFor, tagKey, type ResolvedTag } from '@quadrolab/hmi';
import { BRIDGE_PROTOCOL_VERSION, type BridgeToBrowser, type HmiModbusRequest } from '@quadrolab/modbus';
import { bridgeUnreachableMessage } from '../sim/bridge-hint';

export type LinkState = 'connecting' | 'online' | 'offline';

export interface TagValue {
  value?: boolean | number;
  /** Mensagem quando a leitura falhou (exceção Modbus, timeout...). */
  error?: string;
}

const EXC: Record<number, string> = {
  1: 'função não suportada',
  2: 'endereço inválido',
  3: 'valor inválido',
  4: 'falha no equipamento',
  10: 'Unit ID inexistente',
  11: 'equipamento não responde (simulação parada ou CLP sem alimentação)',
};

export function resolveTag(tag: HmiTag, cfg: HmiConfig): ResolvedTag {
  return { ...tag, unit: tag.unit ?? cfg.connection.unitId };
}

export function useHmiLink(url: string, cfg: HmiConfig | undefined, screen: HmiScreen | undefined, project: string) {
  const ws = useRef<WebSocket>(undefined);
  const pending = useRef(new Map<number, (m: Extract<BridgeToBrowser, { t: 'mb-result' }>) => void>());
  const seq = useRef(0);
  const [state, setState] = useState<LinkState>('connecting');
  const [values, setValues] = useState<Record<string, TagValue>>({});
  const [lastError, setLastError] = useState<string>();

  // conexão com reconexão automática
  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      setState('connecting');
      let s: WebSocket;
      try {
        s = new WebSocket(url);
      } catch (e) {
        setState('offline');
        setLastError((e as Error).message);
        return;
      }
      ws.current = s;
      s.onopen = () => s.send(JSON.stringify({ t: 'hello', protocol: BRIDGE_PROTOCOL_VERSION, project, role: 'hmi' }));
      s.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data)) as BridgeToBrowser;
        if (m.t === 'welcome') {
          setState('online');
          setLastError(undefined);
        } else if (m.t === 'mb-result') {
          pending.current.get(m.id)?.(m);
          pending.current.delete(m.id);
        }
      };
      s.onclose = () => {
        if (!alive) return;
        setState('offline');
        setLastError(bridgeUnreachableMessage());
        pending.current.forEach((r, id) => r({ t: 'mb-result', id, error: 'desconectado' }));
        pending.current.clear();
        retry = setTimeout(open, 2000);
      };
    };
    open();
    return () => {
      alive = false;
      clearTimeout(retry);
      ws.current?.close();
    };
  }, [url, project]);

  const request = useCallback((req: Omit<HmiModbusRequest, 't' | 'id'>) => {
    return new Promise<Extract<BridgeToBrowser, { t: 'mb-result' }>>((resolve) => {
      const s = ws.current;
      if (!s || s.readyState !== WebSocket.OPEN) return resolve({ t: 'mb-result', id: 0, error: 'sem conexão com o bridge' });
      const id = ++seq.current;
      pending.current.set(id, resolve);
      s.send(JSON.stringify({ t: 'mb', id, ...req } satisfies HmiModbusRequest));
      setTimeout(() => {
        if (pending.current.has(id)) {
          pending.current.delete(id);
          resolve({ t: 'mb-result', id, error: 'timeout' });
        }
      }, 3000);
    });
  }, []);

  // polling das tags visíveis
  useEffect(() => {
    if (!cfg || !screen || state !== 'online') return;
    const tags = new Map<string, ResolvedTag>();
    for (const w of screen.widgets) if (w.tag) tags.set(tagKey(resolveTag(w.tag, cfg)), resolveTag(w.tag, cfg));
    const blocks = planReads([...tags.values()]);
    const fcOf = { coil: 1, 'discrete-input': 2, 'holding-register': 3, 'input-register': 4 } as const;
    const target = { host: cfg.connection.host || undefined, port: cfg.connection.port || undefined };
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const next: Record<string, TagValue> = {};
      await Promise.all(
        blocks.map(async (b) => {
          const r = await request({ ...target, unit: b.unit, fc: fcOf[b.table], address: b.address, quantity: b.quantity });
          for (const t of tags.values()) {
            if (t.unit !== b.unit || t.table !== b.table) continue;
            if (r.data) {
              const slice = sliceFor(b, r.data, t);
              if (slice) next[tagKey(t)] = { value: decodeTag(t, slice, cfg.connection.wordOrder ?? 'ABCD') };
            } else if (t.address >= b.address && t.address < b.address + b.quantity) {
              next[tagKey(t)] = { error: r.exception !== undefined ? `exceção ${r.exception.toString(16).padStart(2, '0')}: ${EXC[r.exception] ?? ''}` : r.error };
            }
          }
        }),
      );
      if (stop) return;
      setValues(next);
      timer = setTimeout(tick, cfg.connection.pollMs ?? 200);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [cfg, screen, state, request]);

  const write = useCallback(
    async (tag: HmiTag, value: boolean | number) => {
      if (!cfg) return;
      const t = resolveTag(tag, cfg);
      const w = encodeWrite(t, value, cfg.connection.wordOrder ?? 'ABCD');
      const r = await request({ host: cfg.connection.host || undefined, port: cfg.connection.port || undefined, unit: t.unit, fc: w.fc, address: w.address, values: w.values });
      if (r.error || r.exception !== undefined) setLastError(`Escrita recusada em ${t.table} ${t.address}: ${r.error ?? `exceção ${r.exception} — ${EXC[r.exception!] ?? ''}`}`);
      else setValues((v) => ({ ...v, [tagKey(t)]: { value } })); // otimista até a próxima leitura
    },
    [cfg, request],
  );

  return { state, values, write, lastError, clearError: () => setLastError(undefined) };
}
