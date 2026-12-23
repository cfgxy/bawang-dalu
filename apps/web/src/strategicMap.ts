import type { City, Edge, State } from '@bawang-dalu/core-sim';
import { factionName, regionName } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';

type Ctx = CanvasRenderingContext2D;
type Point = readonly [number, number];
const ring = [[.50, .14], [.82, .40], [.70, .78], [.30, .78], [.18, .40]] as const;
export function cityPosition(state: State, city: City, index: number): Point {
  if (state.scenarioId === 'five-city') return ring[index] ?? ring[0];
  return [Math.max(.07, Math.min(.93, city.x ?? .5)), Math.max(.10, Math.min(.90, city.y ?? .5))];
}
export function cityRank(city: City) { return city.rank ?? (!city.factionId ? 'neutral' : city.fortified ? 'capital' : 'commandery'); }
export function neighborId(edge: Edge, id: string) { return edge.from === id ? edge.to : edge.to === id ? edge.from : undefined; }
export const rankLabel = { capital: '都城', commandery: '郡治', pass: '关隘', neutral: '无主城' } as const;
export const routeLabel = { road: '官道', water: '水路', mountain: '山隘' } as const;

type RouteRelation = 'supply' | 'hostile' | 'truce' | 'neutral';
export function routeRelation(state: State, a: City, b: City): RouteRelation {
  const { factionId: from } = a, { factionId: to } = b;
  if (from === null || to === null) return 'neutral';
  if (from === to) return 'supply';
  return state.diplomacy.some(({ factionIds, status }) => status === 'truce' && factionIds.includes(from) && factionIds.includes(to)) ? 'truce' : 'hostile';
}

export function cityFrontStatus(state: State, city: City) {
  if (!city.factionId) return { kind: 'neutral', label: '无主待占' } as const;
  const neighbors = new Set(state.edges.map((edge) => neighborId(edge, city.id)));
  const relations = new Set(state.cities.filter(({ id }) => neighbors.has(id)).map((other) => routeRelation(state, city, other)));
  if (relations.has('hostile')) return { kind: 'enemy', label: '敌境相邻' } as const;
  if (relations.has('truce')) return { kind: 'truce', label: '停战边界' } as const;
  if (relations.has('neutral')) return { kind: 'neutral', label: '通往无主城' } as const;
  if (relations.has('supply')) return { kind: 'friendly', label: '可补给' } as const;
  return { kind: 'safe', label: '安全' } as const;
}

const shore = 'M0 0H.86L.88 .08 .96 .14 .94 .19 .89 .2 .86 .25 .89 .28 .98 .25 1 .27 .97 .35 .93 .39 .96 .47 .91 .52 .955 .62 .93 .67 .95 .72 .912 .8 .92 .85 .88 .89 .85 .96 .78 .985 .7 .975 .64 1H0Z';
const rivers = [
  ['黄河', '#C5A96A', 3, 'M0 .36C.09 .45 .12 .27 .21 .31S.29 .36 .31 .29 .28 .13 .36 .14 .37 .33 .45 .34 .52 .35 .58 .29 .66 .23 .76 .23 .83 .27 .87 .25', .48, .315],
  ['长江', '#619F97', 3, 'M0 .64C.11 .72 .05 .9 .2 .87S.35 .79 .42 .78 .52 .8 .58 .74 .65 .67 .72 .69 .82 .56 .91 .52', .75, .654],
  ['汉水', '#A0C5B6', 1.7, 'M.16 .42C.23 .43 .26 .43 .3 .49S.37 .6 .44 .62 .47 .72 .55 .765', .37, .55],
  ['淮水', '#839D96', 1.7, 'M.51 .56C.57 .52 .64 .59 .73 .525S.83 .49 .95 .47', .68, .56],
] as const;

function landscape(ctx: Ctx, w: number, h: number, national: boolean) {
  const sea = ctx.createLinearGradient(0, 0, w, h);
  sea.addColorStop(0, '#212E32'); sea.addColorStop(1, '#10272E');
  ctx.fillStyle = sea; ctx.fillRect(0, 0, w, h);
  const land = ctx.createRadialGradient(w * .48, h * .48, 0, w * .48, h * .48, w * .65);
  land.addColorStop(0, '#424539'); land.addColorStop(1, '#222D29');
  ctx.fillStyle = land;
  if (!national) { ctx.fillRect(0, 0, w, h); return; }
  const scaled = (path: Path2D) => { const p = new Path2D(); p.addPath(path, new DOMMatrix([w, 0, 0, h, 0, 0])); return p; };
  const coast = scaled(new Path2D(shore));
  ctx.save(); ctx.strokeStyle = '#72999734'; ctx.lineWidth = 1;
  for (let y = 18; y < h; y += 12) for (let x = w * .65 + (y % 24); x < w; x += 24) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 4, y - 3, x + 10, y); ctx.stroke();
  }
  ctx.restore();
  ctx.fill(coast); ctx.strokeStyle = '#88AA9C70'; ctx.lineWidth = 1.3; ctx.stroke(coast);
  ctx.save(); ctx.clip(coast);
  ctx.strokeStyle = '#EADCB616'; ctx.lineWidth = .6;
  for (let y = 6; y < h; y += 7) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(w * .3, y - 6, w * .64, y + 8, w, y - 5); ctx.stroke();
  }
  ctx.font = '10px serif'; ctx.textAlign = 'center';
  for (const [name, color, width, path, x, y] of rivers) {
    const curve = scaled(new Path2D(path));
    ctx.strokeStyle = `${color}30`; ctx.lineWidth = width + 4; ctx.stroke(curve);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(curve); ctx.fillStyle = color; ctx.fillText(name, x * w, y * h);
  }
  const ranges = [
    ['秦岭', .105, .385, .031, .005, 7, -13], ['太行', .47, .13, -.013, .042, 5, 15],
    ['剑阁', .135, .49, .019, .02, 3, 15], ['三峡', .32, .795, .024, -.013, 3, 15], ['燕山', .72, .074, .031, -.003, 5, 15],
  ] as const;
  ctx.strokeStyle = '#B9A68579'; ctx.fillStyle = '#D1BD927F'; ctx.lineWidth = 1;
  for (const [name, x, y, dx, dy, n, labelDy] of ranges) {
    for (let i = 0; i < n; i++) {
      const px = (x + i * dx) * w, py = (y + i * dy) * h;
      const height = 7 + (i % 3) * 4;
      ctx.beginPath(); ctx.moveTo(px - 10, py + 3); ctx.lineTo(px, py - height); ctx.lineTo(px + 10, py + 3);
      ctx.moveTo(px - 7, py + 4); ctx.lineTo(px, py - height / 2); ctx.lineTo(px + 3, py - 1); ctx.stroke();
    }
    ctx.fillText(name, (x + dx * (n - 1) / 2) * w, (y + dy * (n - 1) / 2) * h + labelDy);
  }
  ctx.restore();
}

const relationInk: Record<RouteRelation, { color: string; dash: number[] }> = {
  supply: { color: '#82C8C0', dash: [] }, hostile: { color: '#D0785E', dash: [6, 5] },
  truce: { color: '#C1B497', dash: [4, 4] }, neutral: { color: '#D7CDB8', dash: [5, 4] },
};
function paintRoute(ctx: Ctx, ax: number, ay: number, bx: number, by: number, kind: NonNullable<Edge['routeKind']>, highlight: boolean, relation: RouteRelation) {
  const dx = bx - ax, dy = by - ay;
  const cx = (ax + bx) / 2 - dy * .12, cy = (ay + by) / 2 + dx * .12;
  const midpoint = (t: number): Point => [(1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t ** 2 * bx, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t ** 2 * by];
  const line = new Path2D(); line.moveTo(ax, ay); line.quadraticCurveTo(cx, cy, bx, by);
  const color = highlight ? relationInk[relation].color : kind === 'water' ? '#82C8C0' : '#C5A96A';
  ctx.save(); ctx.globalAlpha = highlight ? 1 : .25;
  ctx.setLineDash(highlight ? relationInk[relation].dash : kind === 'water' ? [7, 3, 1, 3] : []);
  ctx.strokeStyle = highlight && relation === 'supply' ? '#C6A15B' : '#172220'; ctx.lineWidth = kind === 'mountain' ? 6 : 4; ctx.stroke(line);
  ctx.strokeStyle = color; ctx.lineWidth = kind === 'mountain' ? 4.4 : highlight ? 2.35 : 1.6; ctx.stroke(line);
  if (kind === 'mountain') {
    ctx.strokeStyle = '#242D28'; ctx.lineWidth = highlight ? 1.65 : 1.3; ctx.stroke(line);
    ctx.setLineDash([]); ctx.strokeStyle = color; ctx.lineWidth = 1;
    const angle = Math.atan2(dy, dx);
    for (const t of [.19, .32, .68, .81]) {
      const [x, y] = midpoint(t), nx = Math.sin(angle) * 3.8, ny = -Math.cos(angle) * 3.8;
      ctx.beginPath(); ctx.moveTo(x - nx, y - ny); ctx.lineTo(x + nx, y + ny); ctx.stroke();
    }
  }
  if (highlight && (relation === 'supply' || relation === 'hostile')) {
    const [x, y] = midpoint(.7), [px, py] = midpoint(.68);
    ctx.translate(x, y); ctx.rotate(Math.atan2(y - py, x - px));
    ctx.fillStyle = color; ctx.fill(new Path2D('M5 0L-5-3.5L-3 0L-5 3.5Z'));
  }
  ctx.restore();
  return midpoint(.5);
}

const markings = {
  capital: 'M-8-8h16v16h-16zM5 0A5 5 0 1 1-5 0A5 5 0 1 1 5 0',
  commandery: 'M6 0A6 6 0 1 1-6 0A6 6 0 1 1 6 0M-9 1v5h3m15-5v5h-3',
  pass: 'M-2 6L-8 0 0-8 8 0 2 6M-3 3V0H3V3', neutral: 'M-6-6h12l2 3v9H-8v-9zM-3 0h6',
} as const;
export function drawMap(ctx: Ctx, state: State, w: number, h: number, selectedCity: string) {
  const national = state.scenarioId === 'national-campaign';
  landscape(ctx, w, h, national);
  const places = new Map(state.cities.map((city, i) => [city.id, { city, position: cityPosition(state, city, i) }]));
  if (national) {
    const labels = [[.30, .215], [.57, .094], [.79, .93], [.37, .69], [.09, .825], [.80, .46]];
    ctx.font = '600 12px serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#E9D5AA82';
    [...new Set(state.cities.map(({ region }) => regionName(region)))].forEach((region, i) => {
      const point = labels[i]; if (point) ctx.fillText(region, point[0]! * w, point[1]! * h);
    });
    ctx.textAlign = 'right'; ctx.fillStyle = '#A3C5BD98'; ctx.fillText('东海', w - 12, h * .91);
  }
  const markers = [...places.values()];
  const labels: { x: number; y: number; name: string }[] = [];
  for (const highlight of [false, true]) for (const edge of state.edges) {
    if (Boolean(neighborId(edge, selectedCity)) !== highlight) continue;
    const [start, end] = edge.to === selectedCity ? [edge.to, edge.from] : [edge.from, edge.to];
    const a = places.get(start), b = places.get(end);
    if (!a || !b) continue;
    const [x, y] = paintRoute(ctx, a.position[0] * w, a.position[1] * h, b.position[0] * w, b.position[1] * h,
      edge.routeKind ?? 'road', highlight, routeRelation(state, a.city, b.city));
    if (highlight && edge.corridor) labels.push({ x, y, name: edge.corridor });
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '600 10px system-ui, sans-serif';
  const placed: { x: number; y: number; half: number }[] = [];
  for (const { x, y, name } of labels) {
    const half = ctx.measureText(name).width / 2 + 3;
    const offset = [-8, 8, -20, 20, -32, 32, 0].find((dy) => {
      const candidate = y + dy;
      return candidate > 8 && candidate < h - 8 && markers.every(({ position: [mx, my] }) => Math.abs(x - mx * w) > half + 23 || Math.abs(candidate - (my * h - 5)) > 26)
        && placed.every((p) => Math.abs(x - p.x) > half + p.half || Math.abs(candidate - p.y) > 12);
    });
    if (offset === undefined) continue;
    ctx.fillStyle = '#1D2926E8'; ctx.fillRect(x - half, y + offset - 6, half * 2, 12);
    ctx.fillStyle = '#F4E6C5'; ctx.fillText(name, x, y + offset);
    placed.push({ x, y: y + offset, half });
  }
  for (const { city, position: [x, y] } of markers) {
    ctx.save(); ctx.translate(x * w, y * h - (national ? 19 : 0));
    const rank = cityRank(city);
    const neutral = !city.factionId || rank === 'neutral';
    if (city.id === selectedCity) {
      ctx.beginPath(); ctx.arc(0, 0, 12, Math.PI, Math.PI * 2); ctx.strokeStyle = '#F4E6C5'; ctx.lineWidth = 1.4; ctx.stroke();
    }
    const shape = new Path2D(markings[rank]);
    ctx.lineWidth = 1.25; ctx.strokeStyle = neutral ? '#D7CDB8' : '#E4C888';
    ctx.fillStyle = factionColors[factionName(state, city.factionId)] ?? '#56594E';
    if (!neutral) ctx.fill(shape, 'evenodd');
    ctx.stroke(shape);
    if (rank === 'capital') { ctx.fillStyle = neutral ? '#D7CDB8' : '#E7BE6D'; ctx.fillRect(-1.4, -1.4, 2.8, 2.8); }
    ctx.restore();
  }
}
