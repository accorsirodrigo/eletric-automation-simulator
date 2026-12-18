import { describe, expect, it } from 'vitest';
import {
  PROJECT_FORMAT_VERSION,
  autoWaypoints,
  compactWaypoints,
  copyComponents,
  countCrossings,
  moveComponents,
  moveWaypoint,
  orthoPolyline,
  orthoSegments,
  pasteComponents,
  polylineToPath,
  removeFromProject,
  type Project,
  type RouteEnd,
  type RoutePoint,
} from '../src/index';

const isOrthogonal = (pts: RoutePoint[]) => pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y);

describe('rotas ortogonais', () => {
  it('sem pontos de dobra: sai na vertical, cruza na horizontal e chega na vertical', () => {
    const a: RouteEnd = { x: 0, y: 0, side: 'bottom' };
    const b: RouteEnd = { x: 100, y: 200, side: 'top' };
    const pts = orthoPolyline(a, b, []);
    expect(isOrthogonal(pts)).toBe(true);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[1]).toEqual({ x: 0, y: 15 });
    expect(pts.at(-1)).toEqual({ x: 100, y: 200 });
  });

  it('rota automática entre componentes empilhados é um Z com dobra no meio', () => {
    const a: RouteEnd = { x: 50, y: 100, side: 'bottom' };
    const b: RouteEnd = { x: 150, y: 300, side: 'top' };
    const boxes = [{ x: 0, y: -18, w: 112, h: 118 }, { x: 100, y: 300, w: 112, h: 118 }];
    const wps = autoWaypoints(a, b, boxes);
    const pts = orthoPolyline(a, b, wps);
    expect(isOrthogonal(pts)).toBe(true);
    expect(pts).toEqual([{ x: 50, y: 100 }, { x: 50, y: 200 }, { x: 150, y: 200 }, { x: 150, y: 300 }]);
  });

  it('contorna o corpo do componente quando o destino está acima da saída', () => {
    // borne de baixo do componente A ligado ao borne de cima do mesmo componente
    const box = { x: 0, y: 0, w: 112, h: 118 };
    const a: RouteEnd = { x: 40, y: 118, side: 'bottom' };
    const b: RouteEnd = { x: 70, y: 0, side: 'top' };
    const pts = orthoPolyline(a, b, autoWaypoints(a, b, [box]));
    expect(isOrthogonal(pts)).toBe(true);
    const inner = pts.slice(1, -1);
    expect(countCrossings(inner, [{ x: 1, y: 1, w: 110, h: 116 }])).toBe(0);
  });

  it('é determinística', () => {
    const a: RouteEnd = { x: 10, y: 0, side: 'top' };
    const b: RouteEnd = { x: 300, y: 0, side: 'top' };
    expect(autoWaypoints(a, b, [])).toEqual(autoWaypoints(a, b, []));
  });

  it('trechos arrastáveis apontam para a coordenada do ponto de dobra', () => {
    const a: RouteEnd = { x: 0, y: 0, side: 'bottom' };
    const b: RouteEnd = { x: 100, y: 200, side: 'top' };
    const wps = [{ x: 0, y: 100 }];
    const segs = orthoSegments(a, b, wps);
    const horizontal = segs.find((s) => s.bind?.axis === 'y')!;
    expect(horizontal.a.y).toBe(100);
    expect(horizontal.b.y).toBe(100);
    const moved = moveWaypoint(wps, horizontal.bind!, 150);
    expect(orthoPolyline(a, b, moved)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 150 }, { x: 100, y: 150 }, { x: 100, y: 200 }]);
    expect(wps[0]!.y).toBe(100); // não muta a entrada
  });

  it('compacta pontos que não mudam o desenho', () => {
    const a: RouteEnd = { x: 0, y: 0, side: 'bottom' };
    const b: RouteEnd = { x: 100, y: 200, side: 'top' };
    expect(compactWaypoints(a, b, [{ x: 0, y: 100 }, { x: 100, y: 185 }])).toEqual([{ x: 0, y: 100 }]);
  });

  it('gera path SVG com cantos arredondados', () => {
    const d = polylineToPath([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }]);
    expect(d.startsWith('M 0 0')).toBe(true);
    expect(d).toContain('Q 0 10');
    expect(d.endsWith('L 10 10')).toBe(true);
  });
});

function sample(): Project {
  return {
    formatVersion: PROJECT_FORMAT_VERSION,
    name: 't',
    components: [
      { id: 'PLC1', type: 'plc', position: { x: 10, y: 10 }, program: { language: 'st', source: 'Q0 := I0;' } },
      { id: 'DI1', type: 'di8', position: { x: 320, y: 10 }, expansionOf: 'PLC1', slot: 1 },
      { id: 'K1', type: 'contactor', position: { x: 100, y: 300 }, states: { on: true } },
      { id: 'S1', type: 'button', position: { x: 300, y: 300 } },
    ],
    wires: [
      { id: 'w1', from: { component: 'K1', terminal: 'A1' }, to: { component: 'S1', terminal: '13' }, color: '#e76f52', route: 'ortho', points: [{ x: 150, y: 450 }] },
      { id: 'w2', from: { component: 'K1', terminal: 'A2' }, to: { component: 'PLC1', terminal: 'Q0' } },
    ],
    modbus: { bindings: [{ table: 'coil', address: 0, ref: 'S1.pressed' }] },
  };
}

const prefixes: Record<string, string> = { plc: 'PLC', di8: 'DI', contactor: 'K', button: 'S' };

describe('copiar/colar', () => {
  it('copia só os fios internos à seleção', () => {
    const clip = copyComponents(sample(), ['K1', 'S1']);
    expect(clip.components.map((c) => c.id)).toEqual(['K1', 'S1']);
    expect(clip.wires.map((w) => w.id)).toEqual(['w1']);
  });

  it('cola com novas tags, novos fios remapeados e deslocamento', () => {
    const p = sample();
    let n = 0;
    const r = pasteComponents(p, copyComponents(p, ['K1', 'S1']), { prefixOf: (t) => prefixes[t], newWireId: () => `n${++n}`, offset: { dx: 20, dy: 30 } });
    expect(r.components.map((c) => c.id)).toEqual(['K2', 'S2']);
    expect(r.components[0]!.position).toEqual({ x: 120, y: 330 });
    expect(r.components[0]!.states).toEqual({ on: true });
    expect(r.wires).toEqual([
      { id: 'n1', from: { component: 'K2', terminal: 'A1' }, to: { component: 'S2', terminal: '13' }, color: '#e76f52', route: 'ortho', points: [{ x: 170, y: 480 }] },
    ]);
    // a origem não muda
    expect(p.wires[0]!.points).toEqual([{ x: 150, y: 450 }]);
  });

  it('módulo de expansão acompanha a cópia da CPU; sozinho fica solto', () => {
    const p = sample();
    const opts = { prefixOf: (t: string) => prefixes[t], newWireId: () => 'x', offset: { dx: 0, dy: 0 } };
    const both = pasteComponents(p, copyComponents(p, ['PLC1', 'DI1']), opts);
    const mod = both.components.find((c) => c.type === 'di8')!;
    expect(mod.id).toBe('DI2');
    expect(mod.expansionOf).toBe('PLC2');
    expect(mod.slot).toBe(1);
    expect(both.components[0]!.program).toEqual({ language: 'st', source: 'Q0 := I0;' });

    const alone = pasteComponents(p, copyComponents(p, ['DI1']), opts);
    expect(alone.components[0]!.expansionOf).toBeUndefined();
    expect(alone.components[0]!.slot).toBeUndefined();
    expect(alone.detached.get('DI2')).toBe('PLC1');
  });

  it('tags novas não colidem entre si nem com as existentes', () => {
    const p = sample();
    const clip = copyComponents(p, ['K1']);
    clip.components.push({ ...clip.components[0]!, id: 'K9' });
    const r = pasteComponents(p, clip, { prefixOf: (t) => prefixes[t], newWireId: () => 'x', offset: { dx: 0, dy: 0 } });
    expect(r.components.map((c) => c.id)).toEqual(['K2', 'K3']);
  });
});

describe('mover e excluir em grupo', () => {
  it('mover o grupo desloca os pontos de rota dos fios internos', () => {
    const p = sample();
    moveComponents(p, [{ id: 'K1', x: 110, y: 320 }, { id: 'S1', x: 310, y: 320 }]);
    expect(p.wires[0]!.points).toEqual([{ x: 160, y: 470 }]);
    moveComponents(p, [{ id: 'K1', x: 0, y: 0 }]);
    expect(p.wires[0]!.points).toEqual([{ x: 160, y: 470 }]);
  });

  it('excluir vários remove fios ligados, bindings e solta módulos', () => {
    const p = sample();
    removeFromProject(p, ['PLC1', 'S1']);
    expect(p.components.map((c) => c.id)).toEqual(['DI1', 'K1']);
    expect(p.wires).toEqual([]);
    expect(p.modbus!.bindings).toEqual([]);
    expect(p.components[0]!.expansionOf).toBeUndefined();
  });
});
