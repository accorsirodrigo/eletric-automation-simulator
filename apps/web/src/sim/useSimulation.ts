import { useCallback, useEffect, useRef, useState } from 'react';
import type { McuFirmware, PlcProgram, Project } from '@quadrolab/core';
import type { StateValue } from '@quadrolab/engine';
import type { BridgeStatus, Frame, FromWorker, ToWorker } from './protocol';

const BRIDGE_KEY = 'quadrolab:bridge-url';
export const DEFAULT_BRIDGE_URL = 'ws://127.0.0.1:5021';

export interface SimulationHandle {
  running: boolean;
  frame?: Frame;
  error?: string;
  speed: number;
  start(project: Project): void;
  stop(): void;
  set(component: string, state: string, value: StateValue): void;
  program(component: string, program: PlcProgram): void;
  /** Grava o firmware no microcontrolador com a simulação rodando (null = remove). */
  firmware(component: string, firmware: McuFirmware | null): void;
  /** Envia texto pela serial do microcontrolador. */
  serialWrite(component: string, text: string): void;
  setSpeed(x: number): void;
  clearError(): void;
  bridge: BridgeStatus;
  /** Conecta no bridge Modbus local (url) ou desconecta (null). Lembra a escolha neste navegador. */
  setBridge(url: string | null): void;
}

export function useSimulation(): SimulationHandle {
  const worker = useRef<Worker>(undefined);
  const [running, setRunning] = useState(false);
  const [frame, setFrame] = useState<Frame>();
  const [error, setError] = useState<string>();
  const [speed, setSpeedState] = useState(1);
  const [bridge, setBridgeStatus] = useState<BridgeStatus>({ state: 'off' });

  useEffect(() => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.t === 'frame') setFrame(m.frame);
      else if (m.t === 'bridge') setBridgeStatus(m.status);
      else {
        setError(m.message);
        if (m.fatal) {
          setRunning(false);
          setFrame(undefined);
        }
      }
    };
    worker.current = w;
    try {
      const saved = localStorage.getItem(BRIDGE_KEY);
      if (saved) w.postMessage({ t: 'bridge', url: saved } satisfies ToWorker);
    } catch {
      /* sem armazenamento */
    }
    return () => w.terminate();
  }, []);

  const send = (m: ToWorker) => worker.current?.postMessage(m);

  return {
    running,
    frame,
    error,
    speed,
    start: useCallback((project: Project) => {
      setError(undefined);
      setFrame(undefined);
      setRunning(true);
      send({ t: 'start', project, speed });
    }, [speed]),
    stop: useCallback(() => {
      send({ t: 'stop' });
      setRunning(false);
      setFrame(undefined);
    }, []),
    set: useCallback((component, state, value) => send({ t: 'set', component, state, value }), []),
    program: useCallback((component, program) => send({ t: 'program', component, program }), []),
    firmware: useCallback((component, firmware) => send({ t: 'firmware', component, firmware }), []),
    serialWrite: useCallback((component, text) => send({ t: 'serial', component, text }), []),
    setSpeed: useCallback((x: number) => {
      setSpeedState(x);
      send({ t: 'speed', speed: x });
    }, []),
    clearError: useCallback(() => setError(undefined), []),
    bridge,
    setBridge: useCallback((url: string | null) => {
      try {
        if (url) localStorage.setItem(BRIDGE_KEY, url);
        else localStorage.removeItem(BRIDGE_KEY);
      } catch {
        /* sem armazenamento */
      }
      send({ t: 'bridge', url });
    }, []),
  };
}
