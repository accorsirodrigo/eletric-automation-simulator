import type { McuFirmware, PlcProgram, Project } from '@quadrolab/core';
import type { Fault, McuStatus, StateValue } from '@quadrolab/engine';
import type { PlcMemorySnapshot } from '@quadrolab/plc';

/** UI → worker */
export type ToWorker =
  | { t: 'start'; project: Project; speed: number }
  | { t: 'stop' }
  | { t: 'set'; component: string; state: string; value: StateValue }
  | { t: 'program'; component: string; program: PlcProgram }
  | { t: 'speed'; speed: number }
  /** Grava (ou remove, null) o firmware de um microcontrolador com a simulação rodando. */
  | { t: 'firmware'; component: string; firmware: McuFirmware | null }
  /** Envia texto pela serial de um microcontrolador (monitor serial). */
  | { t: 'serial'; component: string; text: string }
  /** Conecta (url) ou desconecta (null) do bridge Modbus local. */
  | { t: 'bridge'; url: string | null };

export interface BridgeStatus {
  state: 'off' | 'connecting' | 'connected' | 'error';
  url?: string;
  modbus?: { host: string; port: number };
  clients?: number;
  lastClient?: string;
  message?: string;
}

export interface Frame {
  time: number;
  states: Record<string, Record<string, StateValue>>;
  potentials: Record<string, string[]>;
  faults: Fault[];
  plc: Record<string, PlcMemorySnapshot>;
  /** Microcontroladores: firmware, execução e pinos. */
  mcu: Record<string, McuStatus>;
  /** Texto novo recebido pela serial de cada microcontrolador desde o frame anterior. */
  serial: Record<string, string>;
}

/** worker → UI */
export type FromWorker =
  | { t: 'frame'; frame: Frame }
  | { t: 'error'; message: string; fatal: boolean }
  | { t: 'bridge'; status: BridgeStatus };
