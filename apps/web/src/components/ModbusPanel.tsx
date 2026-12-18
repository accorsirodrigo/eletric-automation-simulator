import { useMemo, useState } from 'react';
import type { Project } from '@quadrolab/core';
import { buildModbusLayout, notation } from '@quadrolab/modbus';
import { registry } from '../catalog';
import type { BridgeStatus } from '../sim/protocol';
import { DEFAULT_BRIDGE_URL } from '../sim/useSimulation';
import { Modal } from './Modal';

interface Props {
  project: Project;
  running: boolean;
  status: BridgeStatus;
  onConnect(url: string | null): void;
  update(fn: (p: Project) => void): void;
  onClose(): void;
}

const STATE_TEXT: Record<BridgeStatus['state'], string> = {
  off: 'Desconectado',
  connecting: 'Conectando…',
  connected: 'Conectado ao bridge',
  error: 'Bridge indisponível',
};

export function ModbusPanel(p: Props) {
  const [url, setUrl] = useState(p.status.url ?? DEFAULT_BRIDGE_URL);
  const layout = useMemo(() => buildModbusLayout(p.project, registry), [p.project]);
  const [unit, setUnit] = useState<number | undefined>(layout.units[0]?.unit);
  const shown = layout.entries.filter((e) => e.unit === (unit ?? layout.units[0]?.unit));
  const sandboxed = typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && location.protocol !== 'file:';
  const s = p.status;

  return (
    <Modal wide title="Modbus TCP" kicker="Seu software / SCADA ⇄ bridge local ⇄ esta simulação" onClose={p.onClose}>
      <div className="modbus-grid">
        <section className="modbus-conn">
          <div className={`bridge-state ${s.state}`}>
            <span className="dot" /> {STATE_TEXT[s.state]}
          </div>
          {s.state === 'connected' && (
            <p className="small">
              Seu software deve conectar em <code>{s.modbus?.host}:{s.modbus?.port}</code>
              <br />
              {s.clients ? `${s.clients} cliente(s) Modbus conectado(s)${s.lastClient ? ` · último ${s.lastClient}` : ''}` : 'Nenhum cliente Modbus conectado ainda.'}
              <br />
              {p.running ? 'Simulação rodando: respondendo.' : 'Simulação parada: o Modbus responde exceção 0x0B até você clicar em ▶ Simular.'}
            </p>
          )}
          {s.message && <p className="small warn-text">{s.message}</p>}
          <label className="field">
            <span>Endereço do bridge</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} disabled={s.state === 'connected' || s.state === 'connecting'} />
          </label>
          <div className="row gap">
            {s.state === 'off' ? (
              <button className="primary" onClick={() => p.onConnect(url)}>Conectar</button>
            ) : (
              <button onClick={() => p.onConnect(null)}>Desconectar</button>
            )}
          </div>
          <div className="help small">
            <b>Como usar</b>
            <ol>
              <li>No terminal, na pasta do projeto: <code>npm run bridge</code></li>
              <li>Aqui: <b>Conectar</b>, depois <b>▶ Simular</b>.</li>
              <li>No seu software: Modbus TCP em <code>127.0.0.1:5020</code>, Unit ID da tabela ao lado.</li>
            </ol>
            Para acessar de outra máquina: <code>npm run bridge -- --host 0.0.0.0</code> (o Windows vai pedir liberação no firewall).
            {sandboxed && s.state !== 'connected' && (
              <p className="warn-text">
                Esta página está fora da sua máquina ({location.origin}). Por segurança o bridge só aceita a interface local; para liberar esta
                página rode <code>npm run bridge -- --allow-origin {location.origin}</code> e, se o navegador pedir acesso à rede local, permita.
                Onde a conexão é bloqueada pelo próprio ambiente (ex.: a prévia publicada no claude.ai), rode a interface localmente: <code>npm run dev</code>.
              </p>
            )}
          </div>
          <label className="field">
            <span>Ordem das words (float32 / uint32)</span>
            <select
              value={p.project.modbus?.wordOrder ?? 'ABCD'}
              disabled={p.running}
              onChange={(e) => p.update((d) => { d.modbus = { bindings: d.modbus?.bindings ?? [], ...d.modbus, wordOrder: e.target.value as 'ABCD' | 'CDAB' }; })}
            >
              <option value="ABCD">ABCD — word alta primeiro (padrão)</option>
              <option value="CDAB">CDAB — word baixa primeiro (word swap)</option>
            </select>
          </label>
        </section>

        <section className="modbus-map">
          {layout.issues.length > 0 && <ul className="compile-errors">{layout.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
          {layout.units.length === 0 ? (
            <p className="muted">Este projeto não tem CLP nem mapa manual — nada é exposto no Modbus. Adicione um CLP.</p>
          ) : (
            <>
              <div className="tabs">
                {layout.units.map((u) => (
                  <button key={u.unit} className={(unit ?? layout.units[0]?.unit) === u.unit ? 'active' : ''} onClick={() => setUnit(u.unit)}>
                    Unit {u.unit} · {u.name}
                  </button>
                ))}
              </div>
              <div className="table-scroll">
                <table className="map-table">
                  <thead>
                    <tr>
                      <th>Tabela</th>
                      <th>End.</th>
                      <th>Notação</th>
                      <th>Tipo</th>
                      <th>Acesso</th>
                      <th>Nome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((e) => (
                      <tr key={`${e.table}${e.address}`}>
                        <td>{TABLE_LABEL[e.table]}</td>
                        <td className="num">{e.address}</td>
                        <td className="num">{notation(e.table, e.address)}</td>
                        <td>{e.type}</td>
                        <td>{e.access === 'rw' ? 'L/E' : 'L'}</td>
                        <td>
                          {e.name}
                          {e.description && <div className="muted small">{e.description}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">
                Endereços base 0 no protocolo. Unit ID 0 e 255 respondem como a Unit {layout.defaultUnit}. CLP sem alimentação → exceção 0x0B.
              </p>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}

const TABLE_LABEL = { coil: 'Coil', 'discrete-input': 'Discrete input', 'holding-register': 'Holding reg.', 'input-register': 'Input reg.' } as const;
