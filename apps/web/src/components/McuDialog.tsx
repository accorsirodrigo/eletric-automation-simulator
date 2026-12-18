import { useEffect, useRef, useState } from 'react';
import type { McuBehavior, McuFirmware } from '@quadrolab/core';
import type { McuStatus } from '@quadrolab/engine';
import { HexError, firmwareToHex, parseIntelHex } from '@quadrolab/mcu';
import { Modal } from './Modal';

interface Props {
  tag: string;
  behavior: McuBehavior;
  firmware?: McuFirmware;
  running: boolean;
  status?: McuStatus;
  /** Texto recebido pela serial nesta simulação. */
  serialLog: string;
  onFirmware(firmware: McuFirmware | null): void;
  onSend(text: string): void;
  onClearLog(): void;
  onClose(): void;
}

const LINE_ENDINGS = { none: '', lf: '\n', crlf: '\r\n' } as const;

/** Firmware (Intel HEX), monitor serial e situação dos pinos de um microcontrolador. */
export function McuDialog(p: Props) {
  const [error, setError] = useState<string>();
  const [text, setText] = useState('');
  const [ending, setEnding] = useState<keyof typeof LINE_ENDINGS>('lf');
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [p.serialLog]);

  const load = async (file: File) => {
    setError(undefined);
    try {
      // .hex, .bin ou .elf → Intel HEX validado (ADR 0011); o projeto guarda sempre o HEX
      const hex = firmwareToHex(file.name, new Uint8Array(await file.arrayBuffer()));
      p.onFirmware({ format: 'ihex', name: file.name, hex });
    } catch (e) {
      setError(e instanceof HexError ? `Firmware inválido — ${e.message}` : `Não foi possível ler o arquivo: ${(e as Error).message}`);
    }
  };

  const size = (() => {
    if (!p.firmware) return undefined;
    try {
      return parseIntelHex(p.firmware.hex).used;
    } catch {
      return undefined;
    }
  })();

  const send = () => {
    if (!p.running || !text) return;
    p.onSend(text + LINE_ENDINGS[ending]);
    setText('');
  };

  const pins = p.status ? Object.entries(p.status.pins).filter(([, s]) => s.drive !== 'input') : [];

  return (
    <Modal title={`Microcontrolador ${p.tag}`} kicker={p.behavior.chip.toUpperCase()} wide onClose={p.onClose}>
      <section className="mcu-section">
        <h4>Firmware</h4>
        <p className="muted small">
          Carregue o binário compilado: <code>.hex</code>, <code>.bin</code> ou <code>.elf</code>. Na Arduino IDE:{' '}
          <em>Sketch → Exportar binário compilado</em> e use o <code>.ino.hex</code> sem <code>with_bootloader</code>. O firmware roda isolado num emulador, em tempo virtual.
        </p>
        <div className="row gap wrap">
          <span className="mcu-fw">
            {p.firmware ? (
              <>
                <b>{p.firmware.name}</b>
                {size !== undefined && <span className="muted"> · {(size / 1024).toFixed(1)} KB de 32 KB</span>}
              </>
            ) : (
              <span className="muted">sem firmware</span>
            )}
          </span>
          <button className="primary" onClick={() => fileRef.current?.click()}>
            Carregar firmware…
          </button>
          {p.firmware && <button onClick={() => p.onFirmware(null)}>Remover</button>}
          <input
            ref={fileRef}
            type="file"
            accept=".hex,.ihex,.bin,.elf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void load(f);
            }}
          />
        </div>
        {error && <p className="error small">{error}</p>}
        {p.status?.error && <p className="error small">Firmware inválido: {p.status.error}</p>}
        {p.running && p.status && (
          <p className="small">
            {p.status.running ? `● rodando · ${(p.status.timeMs / 1000).toFixed(1)} s desde o reset` : p.firmware ? '○ parado (sem alimentação ou em RESET)' : '○ sem firmware'}
          </p>
        )}
      </section>

      <section className="mcu-section">
        <div className="row gap wrap mcu-serial-head">
          <h4>Monitor serial</h4>
          <span className="muted small">TX do firmware (Serial.print) · baud não importa no emulador</span>
          <button className="ghost" onClick={p.onClearLog}>Limpar</button>
        </div>
        <pre ref={logRef} className="mcu-serial">{p.serialLog || (p.running ? '' : 'Inicie a simulação para ver a serial.')}</pre>
        <div className="row gap">
          <input
            className="mcu-serial-input"
            value={text}
            disabled={!p.running}
            placeholder={p.running ? 'Texto para enviar (Serial.read)' : 'Inicie a simulação para enviar'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
          />
          <select value={ending} onChange={(e) => setEnding(e.target.value as keyof typeof LINE_ENDINGS)} aria-label="Fim de linha">
            <option value="none">sem fim de linha</option>
            <option value="lf">nova linha (\n)</option>
            <option value="crlf">\r\n</option>
          </select>
          <button className="primary" disabled={!p.running || !text} onClick={send}>
            Enviar
          </button>
        </div>
      </section>

      {p.running && (
        <section className="mcu-section">
          <h4>Pinos em uso</h4>
          {pins.length === 0 ? (
            <p className="muted small">Nenhum pino em saída ou com pull-up.</p>
          ) : (
            <table className="states">
              <tbody>
                {pins.map(([t, s]) => (
                  <tr key={t}>
                    <td>{t}</td>
                    <td>
                      {s.drive === 'output-high' ? 'saída HIGH' : s.drive === 'output-low' ? 'saída LOW' : s.drive === 'pwm' ? `PWM ${Math.round(s.duty * 100)} %` : 'entrada com pull-up'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </Modal>
  );
}
