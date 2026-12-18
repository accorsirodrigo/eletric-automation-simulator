import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { autoWaypoints, compactWaypoints, moveWaypoint, orthoPolyline, orthoSegments, polylineToPath, type Project, type RoutePoint, type RouteSegment, type TerminalRef, type WireRoute } from '@quadrolab/core';
import type { McuStatus, StateValue } from '@quadrolab/engine';
import type { PlcMemorySnapshot } from '@quadrolab/plc';
import type { PlcSystems } from '@quadrolab/core';
import { manifestOf } from '../catalog';
import { layoutOf, potentialColor } from '../geometry';
import { isSelected, makeSelection, selectedComponents, toggleSelection, unionSelection, type Selection } from '../selection';
import { Device, type DeviceBus } from './Device';

export type { Selection } from '../selection';

interface Props {
  project: Project;
  states: Record<string, Record<string, StateValue>>;
  potentials?: Record<string, string[]>;
  plc?: Record<string, PlcMemorySnapshot>;
  /** Microcontroladores (firmware, execução, pinos) do frame atual. */
  mcu?: Record<string, McuStatus>;
  plcSystems?: PlcSystems;
  faultComponents: Set<string>;
  running: boolean;
  selection: Selection;
  onSelect(s: Selection): void;
  /** Move um ou mais componentes (arrasto simples ou em grupo). */
  onMove(moves: { id: string; x: number; y: number }[]): void;
  /** Salva os pontos de dobra de um fio ortogonal ajustado à mão. */
  onRouteWire(id: string, points: RoutePoint[]): void;
  /** Preferência global de desenho dos fios. */
  wireStyle: WireRoute;
  onWireStyle(style: WireRoute): void;
  onConnect(a: TerminalRef, b: TerminalRef): void;
  onControl(component: string, state: string, value: StateValue): void;
  onInfo(type: string, id?: string): void;
  onProgram(id: string): void;
  fitSignal: number;
}

interface View {
  x: number;
  y: number;
  k: number;
}

type Gesture =
  | { kind: 'pan'; startX: number; startY: number; view: View; onDevice: boolean }
  | {
      kind: 'drag';
      anchor: string;
      ids: string[];
      origin: Map<string, { x: number; y: number }>;
      grab: { x: number; y: number };
      startX: number;
      startY: number;
      moved: boolean;
      /** Seleção a aplicar se o toque terminar sem arrastar. */
      tap?: Selection;
    }
  | { kind: 'pinch'; dist: number; cx: number; cy: number; view: View }
  | { kind: 'marquee'; start: { x: number; y: number }; startX: number; startY: number; additive: boolean; base: Selection }
  | { kind: 'route'; wire: string; bind: NonNullable<RouteSegment['bind']>; base: RoutePoint[]; moved: boolean };

/** Distância (px de tela) a partir da qual um toque vira arrasto. */
const TAP_SLOP = 4;

const key = (r: TerminalRef) => `${r.component}.${r.terminal}`;

export function Board(props: Props) {
  const { project, running, selection } = props;
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>({ x: 20, y: 20, k: 0.7 });
  const [dragPos, setDragPos] = useState<Map<string, { x: number; y: number }>>();
  const [pending, setPending] = useState<TerminalRef>();
  const [cursor, setCursor] = useState<{ x: number; y: number }>();
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number }>();
  const [routeDraft, setRouteDraft] = useState<{ id: string; points: RoutePoint[] }>();
  // modo seleção (toque): arrastar o fundo marca uma área e tocar soma/remove da seleção
  const [selectMode, setSelectMode] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture>(undefined);

  const board = project.board ?? { widthMm: 1300, heightMm: 820, rails: [] };

  // posições lidas por ref: o enquadramento só roda ao abrir/ajustar, não a cada edição
  const components = useRef(project.components);
  components.current = project.components;

  const fit = useCallback(() => {
    const el = svg.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 700) {
      // celular: encaixa pela altura (legível) e começa no componente mais à esquerda; arraste para o lado
      const k = Math.min(1, r.height / (board.heightMm + 40));
      const xs = components.current.map((c) => c.position?.x).filter((x): x is number => x !== undefined);
      const left = xs.length ? Math.max(0, Math.min(...xs) - 16) : 0;
      setView({ k, x: 10 - left * k, y: (r.height - board.heightMm * k) / 2 });
      return;
    }
    const k = Math.min(r.width / (board.widthMm + 40), r.height / (board.heightMm + 40));
    setView({ k, x: (r.width - board.widthMm * k) / 2, y: (r.height - board.heightMm * k) / 2 });
  }, [board.widthMm, board.heightMm]);

  useEffect(() => {
    fit();
  }, [fit, props.fitSignal]);

  useEffect(() => {
    if (running) {
      setPending(undefined);
      setSelectMode(false);
    }
  }, [running]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPending(undefined);
      setMarquee(undefined);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const toWorld = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  };

  const positions = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    for (const c of project.components) {
      const p = dragPos?.get(c.id) ?? c.position ?? { x: 40, y: 40 };
      m.set(c.id, { x: p.x, y: p.y });
    }
    return m;
  }, [project.components, dragPos]);

  const boxes = useMemo(
    () =>
      project.components.map((c) => {
        const L = layoutOf(manifestOf(c.type));
        const p = positions.get(c.id)!;
        return { id: c.id, x: p.x, y: p.y, w: L.w, h: L.h };
      }),
    [project.components, positions],
  );

  const terminalPoint = useCallback(
    (r: TerminalRef) => {
      const c = project.components.find((x) => x.id === r.component);
      const p = positions.get(r.component);
      if (!c || !p) return undefined;
      const t = layoutOf(manifestOf(c.type)).terminals.find((t) => t.def.id === r.terminal);
      return t ? { x: p.x + t.x, y: p.y + t.y, side: t.side } : undefined;
    },
    [project.components, positions],
  );

  /** Geometria de cada fio: curva ou rota ortogonal (pontos salvos ou automáticos). */
  const routes = useMemo(() => {
    const m = new Map<string, { d: string; ortho?: { a: ReturnType<typeof terminalPoint> & {}; b: ReturnType<typeof terminalPoint> & {}; waypoints: RoutePoint[] } }>();
    for (const w of project.wires) {
      const a = terminalPoint(w.from);
      const b = terminalPoint(w.to);
      if (!a || !b) continue;
      if ((w.route ?? props.wireStyle) !== 'ortho') {
        m.set(w.id, { d: wirePath(a, b) });
        continue;
      }
      const waypoints = routeDraft?.id === w.id ? routeDraft.points : w.points ?? autoWaypoints(a, b, boxes);
      m.set(w.id, { d: polylineToPath(orthoPolyline(a, b, waypoints)), ortho: { a, b, waypoints } });
    }
    return m;
  }, [project.wires, terminalPoint, boxes, props.wireStyle, routeDraft]);

  /* ------------------------------ ponteiro ------------------------------ */

  const additiveKey = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => e.shiftKey || e.ctrlKey || e.metaKey || selectMode;

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
    gesture.current = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, view };
    setDragPos(undefined);
    setMarquee(undefined);
    setRouteDraft(undefined);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    if (pointers.current.size === 2) return startPinch();
    const target = e.target as Element;
    const deviceId = target.closest('[data-device]')?.getAttribute('data-device');
    if (deviceId && !running) {
      const item = { kind: 'component' as const, id: deviceId };
      const already = isSelected(selection, item);
      let next = selection;
      let tap: Selection;
      if (additiveKey(e)) {
        // Shift/Ctrl/modo seleção: soma ao grupo; tocar (sem arrastar) num já selecionado o remove
        if (already) tap = toggleSelection(selection, item);
        else next = toggleSelection(selection, item);
      } else if (already && selectedComponents(selection).length > 1) {
        tap = item; // arrasta o grupo; um toque simples seleciona só este
      } else {
        next = item;
      }
      if (next !== selection) props.onSelect(next);
      const ids = selectedComponents(next).filter((id) => positions.has(id));
      if (!ids.includes(deviceId)) ids.push(deviceId);
      const origin = new Map(ids.map((id) => [id, positions.get(id)!]));
      gesture.current = { kind: 'drag', anchor: deviceId, ids, origin, grab: toWorld(e.clientX, e.clientY), startX: e.clientX, startY: e.clientY, moved: false, ...(tap ? { tap } : {}) };
      return;
    }
    if (deviceId) props.onSelect({ kind: 'component', id: deviceId });
    if (!deviceId && !running && (e.shiftKey || selectMode)) {
      const start = toWorld(e.clientX, e.clientY);
      gesture.current = { kind: 'marquee', start, startX: e.clientX, startY: e.clientY, additive: e.shiftKey || e.ctrlKey || e.metaKey, base: selection };
      return;
    }
    gesture.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, view, onDevice: !!deviceId };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pending) setCursor(toWorld(e.clientX, e.clientY));
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = svg.current!.getBoundingClientRect();
      const k = clamp(g.view.k * (dist / g.dist), 0.2, 3);
      const cx = (a.x + b.x) / 2 - r.left;
      const cy = (a.y + b.y) / 2 - r.top;
      const wx = (g.cx - r.left - g.view.x) / g.view.k;
      const wy = (g.cy - r.top - g.view.y) / g.view.k;
      setView({ k, x: cx - wx * k, y: cy - wy * k });
    } else if (g.kind === 'pan') {
      setView({ ...g.view, x: g.view.x + e.clientX - g.startX, y: g.view.y + e.clientY - g.startY });
    } else if (g.kind === 'drag') {
      if (!g.moved && Math.abs(e.clientX - g.startX) + Math.abs(e.clientY - g.startY) < TAP_SLOP) return;
      g.moved = true;
      const w = toWorld(e.clientX, e.clientY);
      const o = g.origin.get(g.anchor)!;
      let dx = Math.round((o.x + w.x - g.grab.x) / 5) * 5 - o.x;
      let dy = Math.round((o.y + w.y - g.grab.y) / 5) * 5 - o.y;
      // o grupo inteiro fica dentro da placa
      for (const id of g.ids) {
        const c = project.components.find((x) => x.id === id);
        const p = g.origin.get(id);
        if (!c || !p) continue;
        const L = layoutOf(manifestOf(c.type));
        dx = clamp(dx, -p.x, board.widthMm - L.w - p.x);
        dy = clamp(dy, -p.y, board.heightMm - L.h - p.y);
      }
      setDragPos(new Map(g.ids.map((id) => [id, { x: g.origin.get(id)!.x + dx, y: g.origin.get(id)!.y + dy }])));
    } else if (g.kind === 'marquee') {
      const w = toWorld(e.clientX, e.clientY);
      setMarquee({ x0: g.start.x, y0: g.start.y, x1: w.x, y1: w.y });
    } else if (g.kind === 'route') {
      const w = toWorld(e.clientX, e.clientY);
      const value = Math.round(w[g.bind.axis] / 5) * 5;
      g.moved = true;
      setRouteDraft({ id: g.wire, points: moveWaypoint(g.base, g.bind, value) });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (g?.kind === 'drag') {
      if (g.moved && dragPos) props.onMove([...dragPos].map(([id, p]) => ({ id, x: p.x, y: p.y })));
      else if (!g.moved && g.tap !== undefined) props.onSelect(g.tap);
    }
    if (g?.kind === 'marquee') {
      const small = Math.abs(e.clientX - g.startX) + Math.abs(e.clientY - g.startY) < TAP_SLOP;
      if (small) {
        if (!g.additive) props.onSelect(undefined);
      } else if (marquee) {
        const found = selectInRect(marquee);
        props.onSelect(g.additive ? unionSelection(g.base, found) : found);
      }
      setMarquee(undefined);
    }
    if (g?.kind === 'route') {
      const r = routes.get(g.wire)?.ortho;
      if (g.moved && routeDraft && r) props.onRouteWire(g.wire, compactWaypoints(r.a, r.b, routeDraft.points));
      setRouteDraft(undefined);
    }
    // toque/clique simples no fundo (sem arrastar) limpa a seleção
    if (g?.kind === 'pan' && !g.onDevice && Math.abs(e.clientX - g.startX) + Math.abs(e.clientY - g.startY) < TAP_SLOP) {
      props.onSelect(undefined);
    }
    setDragPos(undefined);
    if (pointers.current.size === 0 || g?.kind === 'pinch') gesture.current = undefined;
  };

  /** Componentes com o centro dentro do retângulo + fios com as duas pontas selecionadas ou dentro dele. */
  const selectInRect = (m: { x0: number; y0: number; x1: number; y1: number }): Selection => {
    const [x0, x1] = [Math.min(m.x0, m.x1), Math.max(m.x0, m.x1)];
    const [y0, y1] = [Math.min(m.y0, m.y1), Math.max(m.y0, m.y1)];
    const inside = (p: { x: number; y: number }) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const comps = boxes.filter((b) => inside({ x: b.x + b.w / 2, y: b.y + b.h / 2 })).map((b) => b.id);
    const set = new Set(comps);
    const wires = project.wires
      .filter((w) => {
        if (set.has(w.from.component) && set.has(w.to.component)) return true;
        const a = terminalPoint(w.from);
        const b = terminalPoint(w.to);
        return !!a && !!b && inside(a) && inside(b);
      })
      .map((w) => w.id);
    return makeSelection(comps, wires);
  };

  const onWirePointerDown = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    const item = { kind: 'wire' as const, id };
    props.onSelect(additiveKey(e) && !running ? toggleSelection(selection, item) : item);
  };

  const onHandlePointerDown = (e: React.PointerEvent, wire: string, bind: NonNullable<RouteSegment['bind']>, base: RoutePoint[]) => {
    e.stopPropagation();
    if (running) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { svg.current?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (pointers.current.size === 2) return startPinch();
    gesture.current = { kind: 'route', wire, bind, base, moved: false };
  };

  const onWheel = (e: React.WheelEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const k = clamp(view.k * Math.exp(-e.deltaY * 0.0015), 0.2, 3);
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    setView({ k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k });
  };

  const onTerminal = (ref: TerminalRef) => {
    if (running) return;
    if (!pending) return setPending(ref);
    if (key(pending) !== key(ref)) props.onConnect(pending, ref);
    setPending(undefined);
  };

  /* ------------------------------ render ------------------------------ */

  const pendingPoint = pending && terminalPoint(pending);
  const editRoute = !running && selection?.kind === 'wire' ? routes.get(selection.id)?.ortho : undefined;
  const px = 1 / view.k; // 1 px de tela em mm da placa
  const multi = selection?.kind === 'multi' ? selection : undefined;

  return (
    <div className="board-wrap">
      <svg
        ref={svg}
        className={`board ${running ? 'is-running' : ''} ${pending ? 'is-wiring' : ''} ${selectMode ? 'is-selecting' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <defs>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#1f2b3d" strokeWidth="1" />
          </pattern>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <rect className="plate" x={0} y={0} width={board.widthMm} height={board.heightMm} rx={8} />
          <rect x={0} y={0} width={board.widthMm} height={board.heightMm} fill="url(#grid)" rx={8} pointerEvents="none" />
          {(board.rails ?? []).map((r, i) => (
            <g key={r.id ?? i} className="rail" pointerEvents="none">
              <rect x={r.x} y={r.y} width={r.orientation === 'h' ? r.length : 28} height={r.orientation === 'h' ? 28 : r.length} rx={3} />
              <rect x={r.x + 3} y={r.y + 11} width={r.orientation === 'h' ? r.length - 6 : 22} height={6} className="rail-slot" />
            </g>
          ))}

          <g className="wires">
            {project.wires.map((w) => {
              const r = routes.get(w.id);
              if (!r) return null;
              const live = running ? potentialColor(props.potentials?.[key(w.from)]) : undefined;
              const sel = isSelected(selection, { kind: 'wire', id: w.id });
              return (
                <g key={w.id} className={`wire ${r.ortho ? 'ortho' : ''}`} onPointerDown={(e) => onWirePointerDown(e, w.id)}>
                  <path d={r.d} className="wire-hit" />
                  {sel && <path d={r.d} className="wire-selected" />}
                  <path
                    d={r.d}
                    className={`wire-line ${live ? 'live' : ''}`}
                    stroke={live ?? (running ? '#3a4658' : w.color ?? '#8295aa')}
                    filter={live && live !== '#3b82f6' ? 'url(#glow)' : undefined}
                  />
                </g>
              );
            })}
            {pendingPoint && cursor && <path d={wirePath(pendingPoint, { ...cursor, side: 'bottom' })} className="wire-rubber" />}
          </g>

          {project.components.map((c) => {
            const p = positions.get(c.id)!;
            return (
              <Device
                key={c.id}
                instance={c}
                x={p.x}
                y={p.y}
                states={props.states[c.id] ?? {}}
                potentials={props.potentials}
                plc={props.plc?.[c.id]}
                mcu={props.mcu?.[c.id]}
                bus={busOf(props.plcSystems, c.id, props.plc)}
                running={running}
                selected={isSelected(selection, { kind: 'component', id: c.id })}
                fault={props.faultComponents.has(c.id)}
                pending={pending?.component === c.id ? pending.terminal : undefined}
                onTerminal={(terminal) => onTerminal({ component: c.id, terminal })}
                onControl={(s, v) => props.onControl(c.id, s, v)}
                onInfo={() => props.onInfo(c.type, c.id)}
                onProgram={() => props.onProgram(c.id)}
              />
            );
          })}

          {/* alças de ajuste da rota ortogonal do fio selecionado: arraste um trecho */}
          {editRoute && selection?.kind === 'wire' &&
            orthoSegments(editRoute.a, editRoute.b, editRoute.waypoints)
              .filter((s) => s.bind && Math.abs(s.a.x - s.b.x) + Math.abs(s.a.y - s.b.y) >= 10 * px)
              .map((s, i) => {
                const mx = (s.a.x + s.b.x) / 2;
                const my = (s.a.y + s.b.y) / 2;
                const horizontal = s.bind!.axis === 'y';
                return (
                  <g
                    key={i}
                    className={`route-handle ${horizontal ? 'h' : 'v'}`}
                    onPointerDown={(e) => onHandlePointerDown(e, selection.id, s.bind!, editRoute.waypoints)}
                  >
                    <circle cx={mx} cy={my} r={18 * px} className="route-handle-hit" />
                    <rect
                      x={mx - (horizontal ? 11 : 4) * px}
                      y={my - (horizontal ? 4 : 11) * px}
                      width={(horizontal ? 22 : 8) * px}
                      height={(horizontal ? 8 : 22) * px}
                      rx={4 * px}
                      strokeWidth={1.5 * px}
                    />
                  </g>
                );
              })}

          {marquee && (
            <rect
              className="marquee"
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              strokeWidth={1.5 * px}
            />
          )}
        </g>
      </svg>
      <div className="board-hud">
        {!running && (
          <button
            className={`icon-btn ${selectMode ? 'active' : ''}`}
            title="Modo seleção: arraste para marcar uma área; toque para somar/remover"
            aria-pressed={selectMode}
            onClick={() => setSelectMode((v) => !v)}
          >
            ⬚
          </button>
        )}
        <button
          className="icon-btn"
          title={props.wireStyle === 'ortho' ? 'Fios ortogonais (toque para curvos)' : 'Fios curvos (toque para ortogonais)'}
          aria-label="Alternar desenho dos fios"
          onClick={() => props.onWireStyle(props.wireStyle === 'ortho' ? 'curve' : 'ortho')}
        >
          {props.wireStyle === 'ortho' ? '⌐' : '∿'}
        </button>
        <button className="icon-btn" title="Aproximar" onClick={() => setView((v) => zoomAt(v, 1.2, svg.current!))}>＋</button>
        <button className="icon-btn" title="Afastar" onClick={() => setView((v) => zoomAt(v, 1 / 1.2, svg.current!))}>－</button>
        <button className="icon-btn" title="Ajustar à tela" onClick={fit}>⤢</button>
      </div>
      {pending && (
        <div className="wiring-hint">
          Ligando <b>{pending.component}.{pending.terminal}</b> → toque em outro borne
          <button onClick={() => setPending(undefined)}>Cancelar</button>
        </div>
      )}
      {!pending && selectMode && (
        <div className="wiring-hint">
          <span>
            {multi
              ? `Seleção: ${multi.components.length} comp. · ${multi.wires.length} fio(s)`
              : selection
                ? '1 item · toque para somar'
                : 'Arraste numa área ou toque para somar'}
          </span>
          <button onClick={() => setSelectMode(false)}>Concluir</button>
        </div>
      )}
    </div>
  );
}

function wirePath(a: { x: number; y: number; side: string }, b: { x: number; y: number; side: string }) {
  const da = a.side === 'top' ? -1 : 1;
  const db = b.side === 'top' ? -1 : 1;
  const reach = Math.min(90, 30 + Math.hypot(a.x - b.x, a.y - b.y) / 4);
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + da * reach}, ${b.x} ${b.y + db * reach}, ${b.x} ${b.y}`;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function zoomAt(v: View, f: number, el: SVGSVGElement): View {
  const r = el.getBoundingClientRect();
  const k = clamp(v.k * f, 0.2, 3);
  const mx = r.width / 2;
  const my = r.height / 2;
  return { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
}

/** Dados de barramento de um módulo de expansão: CPU, slot, endereços globais e memória da CPU. */
function busOf(systems: PlcSystems | undefined, id: string, plc?: Record<string, PlcMemorySnapshot>): DeviceBus | undefined {
  const cpu = systems?.moduleOf.get(id);
  const mod = cpu ? systems!.systems.get(cpu)?.modules.find((m) => m.id === id) : undefined;
  if (!cpu || !mod) return undefined;
  return { cpu, slot: mod.slot, addresses: Object.fromEntries(mod.addresses.map((a) => [a.local, a.address])), mem: plc?.[cpu] };
}
