/** Mensagens WebSocket entre a aba do QuadroLab e o bridge local (JSON). */
import type { ForwardedWrite } from './image-model';
import type { MapEntry, UnitInfo } from './layout';
import type { ModbusImage } from './model';

export const BRIDGE_WS_PORT = 5021;
export const BRIDGE_MODBUS_PORT = 5020;
export const BRIDGE_PROTOCOL_VERSION = 1;

/** Requisição Modbus da IHM (executada pelo bridge como cliente TCP). */
export interface HmiModbusRequest {
  t: 'mb';
  id: number;
  /** Destino; padrão = o próprio bridge (CLP simulado). */
  host?: string;
  port?: number;
  unit: number;
  fc: 1 | 2 | 3 | 4 | 5 | 6 | 15 | 16;
  address: number;
  quantity?: number;
  values?: (boolean | number)[];
}

export type BrowserToBridge =
  /** role 'sim' (padrão): aba com a simulação; 'hmi': janela de IHM (cliente Modbus). */
  | { t: 'hello'; protocol: number; project: string; role?: 'sim' | 'hmi' }
  | HmiModbusRequest
  /** Imagem atual de todos os endereços; null = simulação parada. */
  | { t: 'image'; image: ModbusImage | null }
  /** Mapa (para o console do bridge); enviado ao iniciar a simulação. */
  | { t: 'map'; project: string; units: UnitInfo[]; entries: Pick<MapEntry, 'unit' | 'table' | 'address' | 'type' | 'access' | 'name'>[] }
  | { t: 'write-error'; write: ForwardedWrite; message: string };

export type BridgeToBrowser =
  | { t: 'welcome'; protocol: number; modbus: { host: string; port: number } }
  | { t: 'write'; write: ForwardedWrite }
  | { t: 'clients'; count: number; last?: string }
  | { t: 'replaced' }
  | { t: 'mb-result'; id: number; data?: (boolean | number)[]; exception?: number; error?: string };
