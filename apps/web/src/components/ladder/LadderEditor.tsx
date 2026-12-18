import { useState, type ReactNode } from 'react';
import type { CompareOp, LadderContact, LadderOperand, LadderOutput, LadderRung } from '@quadrolab/core';
import type { CompileIssue, PlcAddressSpace, PlcMemorySnapshot } from '@quadrolab/plc';
import {
  BLOCKS,
  BLOCK_GROUPS,
  CONTACTS,
  bitAddresses,
  blockAvailable,
  defaultOutput,
  numericAddresses,
  numericTargets,
  parseOperand,
  usedAddresses,
  writableBits,
  type OutKind,
} from './blocks';

type Sel = { rung: number; branch: number; idx: number } | { rung: number; out: true } | undefined;

interface Props {
  rungs: LadderRung[];
  onChange(r: LadderRung[]): void;
  space: PlcAddressSpace;
  issues: CompileIssue[];
  /** Memória ao vivo (simulação rodando): colore contatos e mostra valores dos blocos. */
  mem?: PlcMemorySnapshot;
}

const OPS: CompareOp[] = ['>=', '>', '<=', '<', '==', '<>'];

/**
 * Editor Ladder por toque: cada rede é desenhada (trilho, contatos em série/paralelo, bloco de
 * saída). Tocar em um elemento abre o painel de propriedades logo abaixo da rede — nada depende de hover.
 */
export function LadderEditor({ rungs, onChange, space, issues, mem }: Props) {
  const [sel, setSel] = useState<Sel>();
  const mut = (fn: (r: LadderRung[]) => void) => {
    const next = structuredClone(rungs);
    fn(next);
    onChange(next);
  };
  const used = () => usedAddresses(rungs.map((r) => r.output));
  const addRung = (kind: OutKind) => {
    const output = defaultOutput(kind, space, used());
    onChange([...rungs, { branches: [[{ kind: 'no', address: space.inputs[0] ?? 'I0' }]], output }]);
    setSel({ rung: rungs.length, out: true });
  };

  return (
    <div className="ladder">
      {rungs.length === 0 && <p className="muted">Nenhuma rede. Escolha um bloco abaixo para criar a primeira.</p>}
      {rungs.map((rung, ri) => {
        const rungIssues = issues.filter((i) => i.rung === ri);
        const selHere = sel?.rung === ri ? sel : undefined;
        return (
          <section key={ri} className={`ld-rung ${rungIssues.length ? 'bad' : ''}`} aria-label={`Rede ${ri + 1}`}>
            <div className="ld-head">
              <b>Rede {ri + 1}</b>
              <input className="ld-comment" placeholder="comentário" value={rung.comment ?? ''} onChange={(e) => mut((r) => { r[ri]!.comment = e.target.value || undefined; })} />
              <span className="ld-head-actions">
                <button className="icon-btn small" aria-label="Subir rede" disabled={ri === 0} onClick={() => { mut((r) => { [r[ri - 1], r[ri]] = [r[ri]!, r[ri - 1]!]; }); setSel(undefined); }}>↑</button>
                <button className="icon-btn small" aria-label="Descer rede" disabled={ri === rungs.length - 1} onClick={() => { mut((r) => { [r[ri + 1], r[ri]] = [r[ri]!, r[ri + 1]!]; }); setSel(undefined); }}>↓</button>
                <button className="icon-btn small" aria-label="Duplicar rede" onClick={() => mut((r) => { r.splice(ri + 1, 0, structuredClone(r[ri]!)); })}>⧉</button>
                <button className="icon-btn small" aria-label="Excluir rede" onClick={() => { mut((r) => { r.splice(ri, 1); }); setSel(undefined); }}>🗑</button>
              </span>
            </div>

            <div className="ld-diagram">
              <div className="ld-branches">
                {rung.branches.map((b, bi) => (
                  <div key={bi} className="ld-branch">
                    {b.map((c, ci) => (
                      <ContactChip
                        key={ci}
                        c={c}
                        mem={mem}
                        selected={!!selHere && 'idx' in selHere && selHere.branch === bi && selHere.idx === ci}
                        onClick={() => setSel({ rung: ri, branch: bi, idx: ci })}
                      />
                    ))}
                    <button
                      className="ld-add"
                      aria-label={`Adicionar contato em série no ramo ${bi + 1}`}
                      onClick={() => { mut((r) => { r[ri]!.branches[bi]!.push({ kind: 'no', address: space.inputs[0] ?? 'I0' }); }); setSel({ rung: ri, branch: bi, idx: b.length }); }}
                    >＋</button>
                    <span className="ld-wire" />
                  </div>
                ))}
                <button className="ghost small ld-or" onClick={() => { mut((r) => { r[ri]!.branches.push([{ kind: 'no', address: space.inputs[0] ?? 'I0' }]); }); setSel({ rung: ri, branch: rung.branches.length, idx: 0 }); }}>
                  ＋ ramo paralelo (OU)
                </button>
              </div>
              <OutputBlock o={rung.output} mem={mem} selected={!!selHere && 'out' in selHere} onClick={() => setSel({ rung: ri, out: true })} />
            </div>

            {rungIssues.length > 0 && (
              <ul className="ld-issues">
                {rungIssues.map((i, k) => <li key={k}>{i.message}</li>)}
              </ul>
            )}

            {selHere && 'idx' in selHere && rung.branches[selHere.branch]?.[selHere.idx] && (
              <ContactProps
                c={rung.branches[selHere.branch]![selHere.idx]!}
                space={space}
                canLeft={selHere.idx > 0}
                canRight={selHere.idx < rung.branches[selHere.branch]!.length - 1}
                onChange={(c) => mut((r) => { r[ri]!.branches[selHere.branch]![selHere.idx] = c; })}
                onMove={(d) => {
                  mut((r) => {
                    const b = r[ri]!.branches[selHere.branch]!;
                    [b[selHere.idx], b[selHere.idx + d]] = [b[selHere.idx + d]!, b[selHere.idx]!];
                  });
                  setSel({ ...selHere, idx: selHere.idx + d });
                }}
                onDelete={() => {
                  mut((r) => {
                    const bs = r[ri]!.branches;
                    bs[selHere.branch]!.splice(selHere.idx, 1);
                    if (!bs[selHere.branch]!.length && bs.length > 1) bs.splice(selHere.branch, 1);
                  });
                  setSel(undefined);
                }}
                onClose={() => setSel(undefined)}
              />
            )}
            {selHere && 'out' in selHere && (
              <OutputProps
                o={rung.output}
                space={space}
                used={usedAddresses(rungs.filter((_, k) => k !== ri).map((r) => r.output))}
                onChange={(o) => mut((r) => { r[ri]!.output = o; })}
                onClose={() => setSel(undefined)}
              />
            )}
          </section>
        );
      })}

      <div className="ld-palette" aria-label="Paleta de blocos">
        <span className="kicker">Nova rede com…</span>
        <Palette space={space} onPick={addRung} />
      </div>
    </div>
  );
}

/* ------------------------------ desenho ------------------------------ */

function bitOf(mem: PlcMemorySnapshot | undefined, a: string): boolean | undefined {
  return mem ? mem.bits[a] === true : undefined;
}

function numOf(mem: PlcMemorySnapshot | undefined, a: string): number | null | undefined {
  if (!mem) return undefined;
  const [base = '', m] = a.split('.');
  if (m === 'ET') return mem.timers[base]?.elapsedMs ?? 0;
  if (m === 'CV') return mem.counters?.[base]?.cv ?? 0;
  if (m === 'OUT') return mem.pids?.[base]?.out ?? 0;
  if (a in mem.words) return mem.words[a];
  if (mem.reals && a in mem.reals) return mem.reals[a];
  if (a in (mem.aout ?? {})) return mem.aout[a];
  if (a in mem.analog) return mem.analog[a];
  return undefined;
}

const fmt = (v: number | null | undefined) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(2));
const opText = (v: LadderOperand | undefined) => (v === undefined ? '?' : String(v));

function ContactChip({ c, mem, selected, onClick }: { c: LadderContact; mem?: PlcMemorySnapshot; selected: boolean; onClick(): void }) {
  const info = CONTACTS.find((x) => x.kind === c.kind)!;
  let on: boolean | undefined;
  let symbol = info.symbol;
  let sub: string = c.address;
  if (c.kind === 'compare') {
    symbol = `┤${c.op === '==' ? '=' : c.op}├`;
    sub = `${c.address} ${c.op} ${c.against ?? c.value}`;
    const v = numOf(mem, c.address);
    if (mem) sub += ` · ${fmt(v)}`;
  } else {
    const b = bitOf(mem, c.address);
    on = b === undefined ? undefined : c.kind === 'nc' ? !b : b;
  }
  return (
    <button className={`ld-chip ${c.kind} ${on ? 'on' : ''} ${selected ? 'sel' : ''}`} onClick={onClick} aria-pressed={selected} aria-label={`Contato ${info.label} ${sub}`}>
      <span className="ld-sym">{symbol}</span>
      <span className="ld-addr">{sub}</span>
    </button>
  );
}

function OutputBlock({ o, mem, selected, onClick }: { o: LadderOutput; mem?: PlcMemorySnapshot; selected: boolean; onClick(): void }) {
  const b = BLOCKS[o.kind];
  const lines: ReactNode[] = [];
  let on: boolean | undefined;
  switch (o.kind) {
    case 'coil':
    case 'set':
    case 'reset':
      on = bitOf(mem, o.address);
      break;
    case 'ton':
    case 'tof':
    case 'tp': {
      const t = mem?.timers[o.address];
      on = bitOf(mem, o.address);
      lines.push(`PT ${opText(o.presetMs)} ms`);
      if (mem) lines.push(`ET ${t?.elapsedMs ?? 0} ms`);
      break;
    }
    case 'ctu':
    case 'ctd':
    case 'ctud': {
      on = bitOf(mem, o.address);
      lines.push(`PV ${opText(o.preset)}`);
      const extra = [o.kind === 'ctud' && o.down && `CD ${o.down}`, o.reset && `R ${o.reset}`, o.load && `LD ${o.load}`].filter(Boolean).join(' · ');
      if (extra) lines.push(extra);
      if (mem) lines.push(`CV ${mem.counters?.[o.address]?.cv ?? 0}`);
      break;
    }
    case 'move':
      lines.push(`${o.source ?? o.value} → ${o.address}`);
      break;
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
      lines.push(`${opText(o.in1)} ${{ add: '+', sub: '−', mul: '×', div: '÷' }[o.kind]} ${opText(o.in2)} → ${o.address}`);
      break;
    case 'limit':
      lines.push(`${opText(o.min)} ≤ ${opText(o.in)} ≤ ${opText(o.max)} → ${o.address}`);
      break;
    case 'scale':
      lines.push(`${opText(o.in)}: ${o.inMin}…${o.inMax} → ${o.outMin}…${o.outMax}`, `→ ${o.address}${o.clamp === false ? '' : ' (limitado)'}`);
      break;
    case 'pid': {
      const s = mem?.pids?.[o.address];
      lines.push(`SP ${opText(o.sp)} · PV ${opText(o.pv)}`, `→ ${o.output} (${o.outMin}…${o.outMax})`);
      if (s) lines.push(`${s.manual ? 'MAN' : s.enabled ? 'AUTO' : 'parado'} · saída ${fmt(s.out)}${s.fault ? ' · PV inválido' : ''}`);
      on = s ? s.enabled : undefined;
      break;
    }
  }
  if (mem && o.kind !== 'pid' && 'address' in o && !['coil', 'set', 'reset', 'ton', 'tof', 'tp', 'ctu', 'ctd', 'ctud'].includes(o.kind)) {
    lines.push(`= ${fmt(numOf(mem, o.address))}`);
  }
  const isCoil = o.kind === 'coil' || o.kind === 'set' || o.kind === 'reset';
  return (
    <button className={`ld-out ${isCoil ? 'coil' : 'box'} ${on ? 'on' : ''} ${selected ? 'sel' : ''}`} onClick={onClick} aria-pressed={selected} aria-label={`Saída ${b.label} ${o.address}`}>
      {isCoil ? (
        <>
          <span className="ld-sym">{b.symbol}</span>
          <span className="ld-addr">{o.address}</span>
        </>
      ) : (
        <>
          <span className="ld-box-title">
            {b.symbol} <b>{o.address}</b>
          </span>
          {lines.map((l, i) => <span key={i} className="ld-box-line">{l}</span>)}
        </>
      )}
    </button>
  );
}

/* ------------------------------ paleta e propriedades ------------------------------ */

function Palette({ space, current, onPick }: { space: PlcAddressSpace; current?: OutKind; onPick(k: OutKind): void }) {
  return (
    <div className="ld-groups">
      {BLOCK_GROUPS.map((g) => {
        const kinds = g.kinds.filter((k) => blockAvailable(k, space));
        if (!kinds.length) return null;
        return (
          <div key={g.title} className="ld-group">
            <span className="ld-group-title">{g.title}</span>
            <div className="ld-group-items">
              {kinds.map((k) => (
                <button key={k} className={`ld-pal ${current === k ? 'active' : ''}`} onClick={() => onPick(k)} title={BLOCKS[k].help} aria-label={`${BLOCKS[k].symbol} — ${BLOCKS[k].label}`}>
                  <b>{BLOCKS[k].symbol}</b>
                  <span>{BLOCKS[k].label}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Props({ title, help, onClose, children, actions }: { title: string; help?: string; onClose(): void; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ld-props" role="group" aria-label={title}>
      <div className="ld-props-head">
        <b>{title}</b>
        <span className="grow" />
        {actions}
        <button className="small" onClick={onClose}>OK</button>
      </div>
      {help && <p className="muted small ld-help">{help}</p>}
      <div className="ld-fields">{children}</div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="ld-field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function AddrSelect({ value, options, onChange, optional }: { value: string | undefined; options: string[]; onChange(v: string | undefined): void; optional?: boolean }) {
  const opts = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      {optional && <option value="">— nenhum —</option>}
      {opts.map((a) => <option key={a} value={a}>{a}</option>)}
    </select>
  );
}

/** Número com texto local: permite digitar "-", "0." sem perder o valor. */
function NumInput({ value, onChange, step }: { value: number | undefined; onChange(v: number): void; step?: number }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value === undefined ? '' : String(value));
  }
  return (
    <input
      inputMode="decimal"
      type="text"
      value={text}
      step={step}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value.replace(',', '.'));
        if (e.target.value.trim() !== '' && Number.isFinite(n)) {
          setLast(n);
          onChange(n);
        }
      }}
    />
  );
}

/** Operando: número ou endereço (lista sugerida, mas aceita digitação). */
function OperandInput({ value, onChange, list }: { value: LadderOperand | undefined; onChange(v: LadderOperand): void; list: string }) {
  return (
    <input
      type="text"
      list={list}
      autoCapitalize="characters"
      spellCheck={false}
      value={value === undefined ? '' : String(value)}
      placeholder="número ou endereço"
      onChange={(e) => onChange(parseOperand(e.target.value))}
    />
  );
}

function ContactProps(p: {
  c: LadderContact;
  space: PlcAddressSpace;
  canLeft: boolean;
  canRight: boolean;
  onChange(c: LadderContact): void;
  onMove(d: -1 | 1): void;
  onDelete(): void;
  onClose(): void;
}) {
  const { c, space } = p;
  const nums = numericAddresses(space);
  const info = CONTACTS.find((x) => x.kind === c.kind)!;
  return (
    <Props
      title="Contato"
      help={info.help}
      onClose={p.onClose}
      actions={
        <>
          <button className="icon-btn small" aria-label="Mover contato para a esquerda" disabled={!p.canLeft} onClick={() => p.onMove(-1)}>←</button>
          <button className="icon-btn small" aria-label="Mover contato para a direita" disabled={!p.canRight} onClick={() => p.onMove(1)}>→</button>
          <button className="small danger-text" onClick={p.onDelete}>Remover</button>
        </>
      }
    >
      <div className="ld-seg" role="radiogroup" aria-label="Tipo de contato">
        {CONTACTS.filter((k) => k.kind !== 'compare' || nums.length).map((k) => (
          <button
            key={k.kind}
            role="radio"
            aria-checked={c.kind === k.kind}
            className={c.kind === k.kind ? 'active' : ''}
            onClick={() => {
              if (k.kind === c.kind) return;
              if (k.kind === 'compare') p.onChange({ kind: 'compare', address: nums[0]!, op: '>=', value: 0 });
              else p.onChange({ kind: k.kind, address: c.kind === 'compare' ? (space.inputs[0] ?? 'I0') : c.address });
            }}
          >
            <span className="ld-sym">{k.symbol}</span> {k.label}
          </button>
        ))}
      </div>
      {c.kind === 'compare' ? (
        <>
          <Field label="Valor">
            <AddrSelect value={c.address} options={nums} onChange={(v) => v && p.onChange({ ...c, address: v })} />
          </Field>
          <Field label="Operador">
            <select value={c.op} onChange={(e) => p.onChange({ ...c, op: e.target.value as CompareOp })}>
              {OPS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Comparar com">
            <select value={c.against ? 'addr' : 'const'} onChange={(e) => p.onChange(e.target.value === 'addr' ? { ...c, against: nums[0] } : { kind: 'compare', address: c.address, op: c.op, value: c.value })}>
              <option value="const">constante</option>
              <option value="addr">outro valor</option>
            </select>
          </Field>
          {c.against ? (
            <Field label="Outro valor">
              <AddrSelect value={c.against} options={nums} onChange={(v) => v && p.onChange({ ...c, against: v })} />
            </Field>
          ) : (
            <Field label="Constante">
              <NumInput value={c.value} onChange={(v) => p.onChange({ ...c, value: v })} />
            </Field>
          )}
        </>
      ) : (
        <Field label="Bit">
          <AddrSelect value={c.address} options={bitAddresses(space)} onChange={(v) => v && p.onChange({ ...c, address: v })} />
        </Field>
      )}
    </Props>
  );
}

function OutputProps({ o, space, used, onChange, onClose }: { o: LadderOutput; space: PlcAddressSpace; used: Set<string>; onChange(o: LadderOutput): void; onClose(): void }) {
  const listId = 'ld-numeric-operands';
  const nums = numericAddresses(space);
  const targets = numericTargets(space);
  const bits = bitAddresses(space);
  const set = <K extends string>(patch: Partial<Record<K, unknown>>) => onChange({ ...o, ...patch } as LadderOutput);
  const operand = (label: string, key: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <OperandInput list={listId} value={(o as unknown as Record<string, LadderOperand | undefined>)[key]} onChange={(v) => set({ [key]: v })} />
    </Field>
  );
  const number = (label: string, key: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <NumInput value={(o as unknown as Record<string, number | undefined>)[key]} onChange={(v) => set({ [key]: v })} />
    </Field>
  );
  const target = (label = 'Destino (MW/MD/AQ)') => (
    <Field label={label}>
      <AddrSelect value={o.address} options={targets} onChange={(v) => v && set({ address: v })} />
    </Field>
  );
  const optBit = (label: string, key: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <AddrSelect optional value={(o as unknown as Record<string, string | undefined>)[key]} options={bits} onChange={(v) => set({ [key]: v })} />
    </Field>
  );

  let fields: ReactNode;
  switch (o.kind) {
    case 'coil':
    case 'set':
    case 'reset':
      fields = (
        <Field label="Bit (Q/M)">
          <AddrSelect value={o.address} options={writableBits(space)} onChange={(v) => v && set({ address: v })} />
        </Field>
      );
      break;
    case 'ton':
    case 'tof':
    case 'tp':
      fields = (
        <>
          <Field label="Temporizador">
            <AddrSelect value={o.address} options={space.timers} onChange={(v) => v && set({ address: v })} />
          </Field>
          {operand('PT (ms)', 'presetMs', 'constante em ms ou word, ex.: MW3')}
        </>
      );
      break;
    case 'ctu':
    case 'ctd':
    case 'ctud':
      fields = (
        <>
          <Field label="Contador">
            <AddrSelect value={o.address} options={space.counters ?? []} onChange={(v) => v && set({ address: v })} />
          </Field>
          {operand('PV (valor programado)', 'preset')}
          {o.kind === 'ctud' && optBit('CD (descontar)', 'down', 'borda de subida decrementa')}
          {o.kind !== 'ctd' && optBit('R (zerar)', 'reset')}
          {o.kind !== 'ctu' && optBit('LD (carregar PV)', 'load')}
        </>
      );
      break;
    case 'move':
      fields = (
        <>
          <Field label="Origem">
            <OperandInput
              list={listId}
              value={o.source ?? o.value}
              onChange={(v) => onChange(typeof v === 'number' ? { kind: 'move', address: o.address, value: v } : { kind: 'move', address: o.address, source: v })}
            />
          </Field>
          {target()}
        </>
      );
      break;
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
      fields = (
        <>
          {operand('IN1', 'in1')}
          {operand('IN2', 'in2')}
          {target()}
        </>
      );
      break;
    case 'limit':
      fields = (
        <>
          {operand('IN', 'in')}
          {operand('MN (mínimo)', 'min')}
          {operand('MX (máximo)', 'max')}
          {target()}
        </>
      );
      break;
    case 'scale':
      fields = (
        <>
          {operand('IN', 'in')}
          {number('Entrada mín.', 'inMin')}
          {number('Entrada máx.', 'inMax')}
          {number('Saída mín.', 'outMin')}
          {number('Saída máx.', 'outMax')}
          {target()}
          <label className="ld-field ld-check">
            <input type="checkbox" checked={o.clamp !== false} onChange={(e) => set({ clamp: e.target.checked ? undefined : false })} />
            <span>Limitar à faixa de saída</span>
          </label>
        </>
      );
      break;
    case 'pid':
      fields = (
        <>
          <Field label="Malha">
            <AddrSelect value={o.address} options={space.pids ?? []} onChange={(v) => v && set({ address: v })} />
          </Field>
          {operand('SP (setpoint)', 'sp', 'ex.: MD0 ou MW0 (escrito via Modbus/IHM)')}
          {operand('PV (medição)', 'pv', 'ex.: AI0')}
          <Field label="Saída (AQ/MD/MW)">
            <AddrSelect value={o.output} options={targets} onChange={(v) => v && set({ output: v })} />
          </Field>
          {number('Saída mín.', 'outMin')}
          {number('Saída máx.', 'outMax')}
          {operand('Kp (ganho)', 'kp')}
          {operand('Ti (s)', 'ti', '0 = sem integral')}
          {operand('Td (s)', 'td', '0 = sem derivativa')}
          {number('Amostragem (ms)', 'sampleMs', '0 = toda varredura')}
          {optBit('Manual (bit)', 'manual', 'com o bit em 1 a saída = valor manual')}
          {o.manual && operand('Valor manual', 'manualValue')}
          <label className="ld-field ld-check">
            <input type="checkbox" checked={o.invert === true} onChange={(e) => set({ invert: e.target.checked || undefined })} />
            <span>Ação direta (saída sobe quando PV &gt; SP)</span>
          </label>
        </>
      );
      break;
  }

  return (
    <Props title={`${BLOCKS[o.kind].symbol} — ${BLOCKS[o.kind].label}`} help={`${BLOCKS[o.kind].help}${o.kind !== 'coil' && o.kind !== 'set' && o.kind !== 'reset' ? ' A condição da rede é a entrada (EN/IN/CU).' : ''}`} onClose={onClose}>
      <datalist id={listId}>
        {nums.map((a) => <option key={a} value={a} />)}
      </datalist>
      {fields}
      <details className="ld-change">
        <summary>Trocar bloco</summary>
        <Palette space={space} current={o.kind} onPick={(k) => k !== o.kind && onChange(defaultOutput(k, space, used, o))} />
      </details>
    </Props>
  );
}
