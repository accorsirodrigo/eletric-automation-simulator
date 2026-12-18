/**
 * Rotas ortogonais de fio (segmentos horizontais/verticais, estilo diagrama de painel).
 * Geometria pura em mm da placa: sem DOM, usada pela bancada e testável em Node.
 *
 * Modelo: o fio sai do borne na direção natural (para cima nos bornes de cima, para baixo nos
 * de baixo) por um toco de WIRE_STUB mm e passa por pontos de dobra (waypoints). Cada ponto é um
 * canto em que o fio chega na vertical e sai na horizontal; entre dois pontos o trecho é sempre
 * "horizontal, depois vertical". Assim qualquer lista de pontos produz uma rota ortogonal válida,
 * mesmo depois de mover os componentes.
 */

export interface RoutePoint {
  x: number;
  y: number;
}

/** Ponta do fio: posição do borne e lado do componente onde ele fica. */
export interface RouteEnd extends RoutePoint {
  side: 'top' | 'bottom';
}

export interface RouteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Trecho da rota; `bind` diz qual coordenada de qual ponto de dobra o trecho controla. */
export interface RouteSegment {
  a: RoutePoint;
  b: RoutePoint;
  bind?: { index: number; axis: 'x' | 'y' };
}

/** Comprimento do toco que sai do borne antes da primeira dobra (mm). */
export const WIRE_STUB = 15;
/** Folga em volta dos corpos dos componentes ao avaliar colisões (mm). */
const CLEARANCE = 6;

const dir = (e: RouteEnd) => (e.side === 'top' ? -1 : 1);
const stubOf = (e: RouteEnd): RoutePoint => ({ x: e.x, y: e.y + dir(e) * WIRE_STUB });

/** Pontos brutos da rota (com cantos e tocos), na ordem do fio. */
function rawPoints(a: RouteEnd, b: RouteEnd, waypoints: readonly RoutePoint[]): RoutePoint[] {
  const a1 = stubOf(a);
  const b1 = stubOf(b);
  const pts: RoutePoint[] = [{ x: a.x, y: a.y }, a1];
  let prev = a1;
  for (const w of waypoints) {
    pts.push({ x: w.x, y: prev.y }, { x: w.x, y: w.y });
    prev = w;
  }
  pts.push({ x: b1.x, y: prev.y }, b1, { x: b.x, y: b.y });
  return pts;
}

/** Remove pontos repetidos e colineares. */
export function simplifyPolyline(pts: readonly RoutePoint[]): RoutePoint[] {
  const out: RoutePoint[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-6 && Math.abs(last.y - p.y) < 1e-6) continue;
    const prev = out[out.length - 2];
    if (prev && last) {
      const collinear = (Math.abs(prev.x - last.x) < 1e-6 && Math.abs(last.x - p.x) < 1e-6) || (Math.abs(prev.y - last.y) < 1e-6 && Math.abs(last.y - p.y) < 1e-6);
      if (collinear) out.pop();
    }
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

/** Polilinha ortogonal (simplificada) de `a` até `b` passando pelos pontos de dobra. */
export function orthoPolyline(a: RouteEnd, b: RouteEnd, waypoints: readonly RoutePoint[]): RoutePoint[] {
  return simplifyPolyline(rawPoints(a, b, waypoints));
}

/**
 * Trechos da rota com a coordenada que cada um controla: arrastar um trecho vertical muda o x
 * do ponto de dobra correspondente; um horizontal muda o y. Tocos e trechos presos ao borne não
 * têm `bind`. Trechos de comprimento zero são omitidos.
 */
export function orthoSegments(a: RouteEnd, b: RouteEnd, waypoints: readonly RoutePoint[]): RouteSegment[] {
  const pts = rawPoints(a, b, waypoints);
  const segs: RouteSegment[] = [];
  const n = waypoints.length;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    if (Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6) continue;
    // índices: 0 = a, 1 = toco a; para o ponto k: 2+2k = canto, 3+2k = ponto; depois canto final, toco b, b
    let bind: RouteSegment['bind'];
    if (i >= 2 && i < 2 + 2 * n) {
      const k = Math.floor((i - 2) / 2);
      bind = (i - 2) % 2 === 0 ? { index: k, axis: 'x' } : { index: k, axis: 'y' };
    }
    segs.push(bind ? { a: p, b: q, bind } : { a: p, b: q });
  }
  return segs;
}

/** Comprimento total de uma polilinha. */
export function polylineLength(pts: readonly RoutePoint[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.abs(pts[i]!.x - pts[i - 1]!.x) + Math.abs(pts[i]!.y - pts[i - 1]!.y);
  return s;
}

/** Quantos trechos da polilinha atravessam o interior de algum retângulo. */
export function countCrossings(pts: readonly RoutePoint[], rects: readonly RouteRect[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]!;
    const q = pts[i]!;
    for (const r of rects) if (segmentHitsRect(p, q, r)) n++;
  }
  return n;
}

function segmentHitsRect(p: RoutePoint, q: RoutePoint, r: RouteRect): boolean {
  const x0 = Math.min(p.x, q.x);
  const x1 = Math.max(p.x, q.x);
  const y0 = Math.min(p.y, q.y);
  const y1 = Math.max(p.y, q.y);
  return x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
}

const inflate = (r: RouteRect, m: number): RouteRect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const touches = (r: RouteRect, p: RoutePoint) => p.x >= r.x - 0.5 && p.x <= r.x + r.w + 0.5 && p.y >= r.y - 0.5 && p.y <= r.y + r.h + 0.5;

/**
 * Rota automática: escolhe, entre algumas rotas candidatas de até duas dobras, a que não
 * atravessa corpos de componentes, com menor comprimento e menos dobras. Determinística.
 * `obstacles` são os corpos dos componentes da placa (os das pontas incluídos).
 */
export function autoWaypoints(a: RouteEnd, b: RouteEnd, obstacles: readonly RouteRect[] = []): RoutePoint[] {
  const a1 = stubOf(a);
  const b1 = stubOf(b);
  const ends = obstacles.filter((r) => touches(r, a) || touches(r, b));
  const blocked = obstacles.map((r) => inflate(r, CLEARANCE));

  const xs = new Set<number>([b1.x, a1.x, (a1.x + b1.x) / 2]);
  const ys = new Set<number>([(a1.y + b1.y) / 2, a1.y, b1.y, Math.min(a1.y, b1.y), Math.max(a1.y, b1.y)]);
  if (ends.length) {
    const left = Math.min(...ends.map((r) => r.x));
    const right = Math.max(...ends.map((r) => r.x + r.w));
    const top = Math.min(...ends.map((r) => r.y));
    const bottom = Math.max(...ends.map((r) => r.y + r.h));
    xs.add(left - WIRE_STUB);
    xs.add(right + WIRE_STUB);
    ys.add(top - WIRE_STUB);
    ys.add(bottom + WIRE_STUB);
    // vão entre os dois componentes, se estiverem lado a lado
    const [ra, rb] = [ends.find((r) => touches(r, a)), ends.find((r) => touches(r, b))];
    if (ra && rb && ra !== rb) {
      if (ra.x + ra.w < rb.x) xs.add((ra.x + ra.w + rb.x) / 2);
      else if (rb.x + rb.w < ra.x) xs.add((rb.x + rb.w + ra.x) / 2);
    }
  }

  let best: { pts: RoutePoint[]; score: number } | undefined;
  for (const y1 of ys) {
    for (const xm of xs) {
      const wps = [{ x: a1.x, y: y1 }, { x: xm, y: b1.y }];
      const full = orthoPolyline(a, b, wps);
      // os tocos saem do corpo do próprio componente: avalia só o miolo da rota
      const inner = simplifyPolyline([a1, ...rawPoints(a, b, wps).slice(2, -2), b1]);
      const bends = Math.max(0, full.length - 2);
      const score = countCrossings(inner, blocked) * 10000 + polylineLength(full) + bends * 12;
      if (!best || score < best.score - 1e-9) best = { pts: wps, score };
    }
  }
  return compactWaypoints(a, b, best!.pts);
}

/** Remove pontos de dobra que não mudam o desenho. */
export function compactWaypoints(a: RouteEnd, b: RouteEnd, waypoints: readonly RoutePoint[]): RoutePoint[] {
  const out = waypoints.map((p) => ({ x: p.x, y: p.y }));
  const target = orthoPolyline(a, b, out);
  for (let i = out.length - 1; i >= 0; i--) {
    const trial = out.filter((_, j) => j !== i);
    if (samePolyline(orthoPolyline(a, b, trial), target)) out.splice(i, 1);
  }
  return out;
}

function samePolyline(p: readonly RoutePoint[], q: readonly RoutePoint[]) {
  return p.length === q.length && p.every((v, i) => Math.abs(v.x - q[i]!.x) < 1e-6 && Math.abs(v.y - q[i]!.y) < 1e-6);
}

/** Atributo `d` de um <path> SVG com cantos levemente arredondados. */
export function polylineToPath(pts: readonly RoutePoint[], radius = 4): string {
  if (pts.length === 0) return '';
  const f = (n: number) => Math.round(n * 100) / 100;
  let d = `M ${f(pts[0]!.x)} ${f(pts[0]!.y)}`;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]!;
    const next = pts[i + 1];
    if (!next || radius <= 0) {
      d += ` L ${f(p.x)} ${f(p.y)}`;
      continue;
    }
    const prev = pts[i - 1]!;
    const lin = Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
    const lout = Math.abs(next.x - p.x) + Math.abs(next.y - p.y);
    const r = Math.min(radius, lin / 2, lout / 2);
    const ux = Math.sign(p.x - prev.x);
    const uy = Math.sign(p.y - prev.y);
    const vx = Math.sign(next.x - p.x);
    const vy = Math.sign(next.y - p.y);
    d += ` L ${f(p.x - ux * r)} ${f(p.y - uy * r)} Q ${f(p.x)} ${f(p.y)} ${f(p.x + vx * r)} ${f(p.y + vy * r)}`;
  }
  return d;
}

/** Copia os pontos de dobra trocando uma coordenada (arrasto de um trecho). */
export function moveWaypoint(waypoints: readonly RoutePoint[], bind: { index: number; axis: 'x' | 'y' }, value: number): RoutePoint[] {
  return waypoints.map((p, i) => (i === bind.index ? { ...p, [bind.axis]: value } : { ...p }));
}
