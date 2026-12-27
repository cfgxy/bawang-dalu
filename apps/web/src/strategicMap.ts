import type { City, Edge, State } from '@bawang-dalu/core-sim';
import { factionName, regionName } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { isV3Ruleset } from './ruleset.js';
import { getV3Terrain } from './v3Terrain.js';

type Ctx = CanvasRenderingContext2D;
type Point = readonly [number, number];
export type StrategicLayers = { factions: boolean; supply: boolean; forces: boolean; roads: boolean };
export type StrategicSeason = 'spring' | 'summer' | 'autumn' | 'winter';
const ring = [[.50, .14], [.82, .40], [.70, .78], [.30, .78], [.18, .40]] as const;
export function cityPosition(state: State, city: City, index: number): Point {
  if (state.scenarioId === 'five-city') return ring[index] ?? ring[0];
  return [Math.max(.07, Math.min(.93, city.x ?? .5)), Math.max(.10, Math.min(.90, city.y ?? .5))];
}
export function cityRank(city: City) { return city.rank ?? (!city.factionId ? 'neutral' : city.fortified ? 'capital' : 'commandery'); }
export function neighborId(edge: Edge, id: string) { return edge.from === id ? edge.to : edge.to === id ? edge.from : undefined; }
export const rankLabel = { capital: '都城', commandery: '郡治', pass: '关隘', neutral: '无主城' } as const;
export const routeLabel = { road: '官道', water: '水路', mountain: '山隘' } as const;
function factionColor(state: State, factionId: string | null, fallback: string) {
  if (factionId === state.customFactionMeta?.factionId) return `#${[0xD32F2F, 0x1976D2, 0x388E3C, 0xF57C00, 0x7B1FA2, 0x00838F, 0x5D4037, 0x455A64][state.customFactionMeta.flagColor]!.toString(16).padStart(6, '0')}`;
  return factionColors[factionName(state, factionId)] ?? fallback;
}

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
  ctx.font = "11px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif"; ctx.textAlign = 'center'; ctx.lineWidth = 2.4; ctx.strokeStyle = '#10201D';
  for (const [name, color, width, path, x, y] of rivers) {
    const curve = scaled(new Path2D(path));
    ctx.strokeStyle = `${color}30`; ctx.lineWidth = width + 4; ctx.stroke(curve);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(curve); ctx.fillStyle = color; ctx.strokeText(name, x * w, y * h); ctx.fillText(name, x * w, y * h);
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
    const labelX = (x + dx * (n - 1) / 2) * w, labelY = (y + dy * (n - 1) / 2) * h + labelDy;
    ctx.strokeText(name, labelX, labelY); ctx.fillText(name, labelX, labelY);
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
function drawV3Atlas(ctx: Ctx, state: State, w: number, h: number, selectedCity: string, layers: StrategicLayers, season: StrategicSeason) {
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(getV3Terrain(season), 0, 0, w, h);
  const reliefPlaces = new Map(state.cities.map((city, i) => [city.id, { city, position: cityPosition(state, city, i) }]));
  if (layers.factions) for (const faction of state.factions) {
    const owned = state.cities.filter((city) => city.factionId === faction.id);
    if (!owned.length) continue;
    const cx = owned.reduce((sum, city) => sum + cityPosition(state, city, state.cities.indexOf(city))[0], 0) / owned.length * w;
    const cy = owned.reduce((sum, city) => sum + cityPosition(state, city, state.cities.indexOf(city))[1], 0) / owned.length * h;
    const color = factionColor(state, faction.id, '#8D9E65');
    ctx.save(); ctx.strokeStyle = color + 'A0'; ctx.fillStyle = color + '12'; ctx.lineWidth = 1.4; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.ellipse(cx, cy, Math.min(w, h) * .105, Math.min(w, h) * .075, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  ctx.save(); ctx.font = "12px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif"; ctx.textAlign = 'center'; ctx.fillStyle = '#EFE7CC'; ctx.strokeStyle = '#101913CC'; ctx.lineWidth = 3;
  const regions = [['冀并',.59,.115],['司兖',.52,.40],['徐淮',.78,.47],['荆襄',.39,.68],['巴蜀',.145,.835],['扬州',.79,.87]] as const;
  for (const [name,x,y] of regions) { ctx.strokeText(name,w*x,h*y); ctx.fillText(name,w*x,h*y); }
  const mountainLabels = [['燕山',.75,.045],['太行',.44,.24],['秦岭',.25,.38],['巫山',.35,.72],['南岭',.58,.9],['浙东',.79,.79]] as const;
  for (const [name,x,y] of mountainLabels) { ctx.strokeText(name,w*x,h*y); ctx.fillStyle='#E8D6AC'; ctx.fillText(name,w*x,h*y); ctx.fillStyle='#F2E8D0C9'; }
  const reliefRivers = [
    ['黄河','M.006 .299 C.12 .28 .26 .321 .308 .281 .295 .18 .32 .135 .367 .154 .365 .275 .405 .325 .484 .33 .561 .31 .642 .26 .72 .23 .81 .235 .891 .247'],
    ['长江','M0 .795 C.089 .824 .156 .853 .245 .876 .306 .849 .38 .808 .454 .765 .532 .77 .583 .754 .64 .708 .708 .699 .774 .651 .834 .597 .897 .558 .973 .559'],
    ['汉水','M.145 .453 C.213 .457 .273 .481 .326 .548 .392 .586 .437 .617 .477 .685 .513 .754 .532 .77'],
    ['淮水','M.516 .506 C.573 .528 .641 .565 .713 .551 .785 .503 .856 .479 .955 .48'],
    ['湘水','M.545 .979 C.57 .938 .587 .884 .614 .846 .599 .795 .583 .754'],
    ['渭水','M.035 .353 C.114 .338 .198 .325 .258 .339 .292 .334 .324 .295'],
  ] as const;
  for (const [,path] of reliefRivers) { const river=new Path2D(); river.addPath(new Path2D(path),new DOMMatrix([w,0,0,h,0,0])); ctx.strokeStyle='#153F47A8'; ctx.lineWidth=4.5; ctx.lineCap='round'; ctx.stroke(river); ctx.strokeStyle='#B8D8C9'; ctx.lineWidth=1.35; ctx.stroke(river); }
  const riverLabels = [['黄河',.49,.30],['长江',.76,.65],['汉水',.34,.57],['淮水',.67,.58],['湘水',.645,.805],['渭水',.15,.31]] as const;
  for (const [name,x,y] of riverLabels) { ctx.strokeText(name,w*x,h*y); ctx.fillStyle='#D8EEE0'; ctx.fillText(name,w*x,h*y); ctx.fillStyle='#F2E8D0C9'; }
  ctx.restore();
  if (layers.roads || layers.supply) for (const edge of state.edges) {
    const a=reliefPlaces.get(edge.from), b=reliefPlaces.get(edge.to); if(!a||!b) continue;
    const relation=routeRelation(state,a.city,b.city), highlight=edge.from===selectedCity||edge.to===selectedCity;
    if (!layers.roads && !(layers.supply && relation !== 'neutral') && !highlight) continue;
    const [ax,ay]=[a.position[0]*w,a.position[1]*h], [bx,by]=[b.position[0]*w,b.position[1]*h];
    const path=new Path2D(); path.moveTo(ax,ay); path.quadraticCurveTo((ax+bx)/2-(by-ay)*.12,(ay+by)/2+(bx-ax)*.12,bx,by);
    const water=edge.routeKind==='water', mountain=edge.routeKind==='mountain';
    ctx.save(); ctx.globalAlpha=highlight?1:.72; ctx.setLineDash(water?[7,3,1,3]:mountain?[2,3]:[]); ctx.strokeStyle='#17221B'; ctx.lineWidth=mountain?5:3.5; ctx.stroke(path);
    ctx.strokeStyle=layers.supply&&relation!=='neutral'?(relation==='supply'?'#7DC8B9':relation==='hostile'?'#D28267':'#E1D2A8'):(water?'#72BEB4':'#C5A96A'); ctx.lineWidth=highlight?2:1.5; ctx.stroke(path); ctx.restore();
  }
  if (layers.forces) for (const {city,position:[nx,ny]} of reliefPlaces.values()) {
    const x=nx*w,y=ny*h,rank=cityRank(city); ctx.save(); ctx.translate(x,y);
    ctx.fillStyle='#17221B'; ctx.strokeStyle='#BCA16C'; ctx.lineWidth=1.2;
    ctx.fillRect(-9,-7,18,12); ctx.strokeRect(-9,-7,18,12);
    if(rank==='capital'){ctx.fillRect(-11,-12,22,5);ctx.strokeRect(-11,-12,22,5);ctx.beginPath();ctx.moveTo(-8,-12);ctx.lineTo(-8,-17);ctx.lineTo(-4,-17);ctx.lineTo(-4,-12);ctx.moveTo(4,-12);ctx.lineTo(4,-17);ctx.lineTo(8,-17);ctx.lineTo(8,-12);ctx.stroke();}
    else if(rank==='pass'){ctx.fillRect(-14,-8,4,13);ctx.fillRect(10,-8,4,13);ctx.strokeRect(-14,-8,4,13);ctx.strokeRect(10,-8,4,13);}
    else if(rank==='neutral'){ctx.beginPath();ctx.moveTo(-7,-8);ctx.lineTo(0,-12);ctx.lineTo(7,-8);ctx.stroke();}
    else {ctx.beginPath();ctx.moveTo(-6,-10);ctx.lineTo(0,-14);ctx.lineTo(6,-10);ctx.stroke();}
    ctx.restore();
  }
  return;
  /* legacy v3 atlas kept below for the non-v3 rendering reference */
  const sea = ctx.createLinearGradient(0, 0, w, h);
  sea.addColorStop(0, '#5D7884'); sea.addColorStop(1, '#4A6572'); ctx.fillStyle = sea; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.strokeStyle = '#DCE5DC30'; ctx.lineWidth = 1;
  for (let y = 8; y < h; y += 18) for (let x = w * .64 + (y % 36); x < w; x += 30) { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 6, y - 4, x + 14, y); ctx.stroke(); }
  ctx.restore();
  const coast = new Path2D(); coast.moveTo(0, 0); coast.lineTo(w * .86, 0); coast.bezierCurveTo(w * .9, h * .06, w * .85, h * .12, w * .95, h * .18); coast.bezierCurveTo(w, h * .25, w * .9, h * .33, w * .97, h * .43); coast.bezierCurveTo(w * .9, h * .59, w * .98, h * .72, w * .88, h * .9); coast.quadraticCurveTo(w * .8, h, w * .65, h); coast.lineTo(0, h); coast.closePath();
  const land = ctx.createRadialGradient(w * .43, h * .47, 5, w * .43, h * .47, w * .76); land.addColorStop(0, '#D9C79E'); land.addColorStop(1, '#CBB582');
  ctx.fillStyle = land; ctx.fill(coast); ctx.strokeStyle = '#E8D8B4'; ctx.lineWidth = 2; ctx.stroke(coast);
  ctx.save(); ctx.clip(coast);
  const paper = ctx.createLinearGradient(0, 0, w, h); paper.addColorStop(0, '#FFFFFF0C'); paper.addColorStop(.5, '#755E3212'); paper.addColorStop(1, '#FFFFFF0A'); ctx.fillStyle = paper; ctx.fillRect(0, 0, w, h);
  const seasonColor: Record<StrategicSeason, string> = { spring: '#94A678', summer: '#698D6B', autumn: '#B08752', winter: '#A7ADA0' };
  const wash = ctx.createRadialGradient(w * .48, h * .5, 4, w * .48, h * .5, w * .58); wash.addColorStop(0, `${seasonColor[season]}35`); wash.addColorStop(1, `${seasonColor[season]}00`); ctx.fillStyle = wash; ctx.fillRect(0, 0, w, h);
  const terrainWashes = [
    [.30, .28, .23, '#9B9D7550'], [.73, .25, .19, '#A4A87C48'], [.24, .72, .18, '#788C6F42'],
    [.12, .27, .17, '#A7A08040'], [.60, .57, .23, '#8E987345'],
  ] as const;
  for (const [nx, ny, radius, color] of terrainWashes) { const r = Math.min(w, h) * radius; const terrain = ctx.createRadialGradient(nx * w, ny * h, 2, nx * w, ny * h, r); terrain.addColorStop(0, color); terrain.addColorStop(1, '#FFFFFF00'); ctx.fillStyle = terrain; ctx.fillRect(nx * w - r, ny * h - r, r * 2, r * 2); }
  const places = new Map(state.cities.map((city, i) => [city.id, { city, position: cityPosition(state, city, i) }]));
  if (layers.factions) {
    for (const faction of state.factions) {
      const owned = state.cities.filter((city) => city.factionId === faction.id); if (!owned.length) continue;
      const cx = owned.reduce((sum, city) => sum + cityPosition(state, city, state.cities.indexOf(city))[0], 0) / owned.length * w;
      const cy = owned.reduce((sum, city) => sum + cityPosition(state, city, state.cities.indexOf(city))[1], 0) / owned.length * h;
      const radius = Math.min(w, h) * (.16 + Math.sqrt(owned.length) * .045); const area = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius); const color = factionColor(state, faction.id, '#78806A'); area.addColorStop(0, `${color}30`); area.addColorStop(1, `${color}00`); ctx.fillStyle = area; ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
      ctx.strokeStyle = `${color}70`; ctx.lineWidth = 1; ctx.setLineDash([5, 6]); ctx.beginPath(); ctx.arc(cx, cy, radius * .7, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  const riverPaths = [
    ['黄河', 'M0 0.36 C.09 .45 .12 .27 .21 .31 S.29 .36 .31 .29 .28 .13 .36 .14 .37 .33 .45 .34 .52 .35 .58 .29 .66 .23 .76 .23 .83 .27 .87 .25', .48, .315],
    ['长江', 'M0 .64 C.11 .72 .05 .9 .2 .87 S.35 .79 .42 .78 .52 .8 .58 .74 .65 .67 .72 .69 .82 .56 .91 .52', .63, .73],
    ['汉水', 'M.16 .42 C.23 .43 .26 .43 .3 .49 S.37 .6 .44 .62 .47 .72 .55 .765', .36, .56],
    ['淮水', 'M.51 .56 C.57 .52 .64 .59 .73 .525 S.83 .49 .95 .47', .74, .525],
    ['湘水', 'M.48 .75 C.44 .72 .4 .76 .38 .82', .42, .76], ['渭水', 'M.22 .31 C.28 .28 .32 .3 .36 .32', .29, .295],
  ] as const;
  for (const [name, path, labelX, labelY] of riverPaths) { const line = new Path2D(); const normalized = new Path2D(path); line.addPath(normalized, new DOMMatrix([w, 0, 0, h, 0, 0])); ctx.strokeStyle = '#477A8170'; ctx.lineWidth = 5; ctx.stroke(line); ctx.strokeStyle = '#D9E4D398'; ctx.lineWidth = 1.2; ctx.stroke(line); ctx.fillStyle = '#355D66B0'; ctx.font = "11px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif"; ctx.textAlign = 'center'; ctx.fillText(name, w * labelX, h * labelY); }
  const ranges = [['燕山', .72, .09, .028, -.003, 7], ['太行', .47, .16, -.012, .04, 7], ['秦岭', .1, .39, .035, .005, 9], ['巫山', .34, .76, .022, -.012, 6], ['南岭', .53, .86, .028, -.002, 8], ['浙东', .77, .7, .02, -.014, 5]] as const;
  for (const [name, x, y, dx, dy, count] of ranges) {
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) { const px = (x + i * dx) * w, py = (y + i * dy) * h, ht = 9 + i % 3 * 4;
      ctx.strokeStyle = '#665A45B0'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(px - 16, py + 5); ctx.bezierCurveTo(px - 10, py - 2, px - 8, py - ht * .45, px - 2, py - ht * .7); ctx.bezierCurveTo(px + 5, py - ht, px + 9, py - 4, px + 16, py + 5); ctx.stroke();
      ctx.strokeStyle = '#EFE2C1'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px - 12, py + 3); ctx.bezierCurveTo(px - 7, py - 5, px - 5, py - ht * .52, px + 1, py - ht * .72); ctx.bezierCurveTo(px + 7, py - ht, px + 10, py - 2, px + 14, py + 4); ctx.stroke();
      ctx.strokeStyle = '#8B8062'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(px + 1, py - ht * .7); ctx.bezierCurveTo(px + 1, py - 2, px + 7, py, px + 10, py + 4); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = '#514F40B0'; ctx.font = "11px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif"; ctx.fillText(name, (x + dx * count / 2) * w, (y + dy * count / 2) * h + 20);
  }
  if (layers.roads || layers.supply) for (const edge of state.edges) {
    const a = places.get(edge.from), b = places.get(edge.to); if (!a || !b) continue;
    const highlight = edge.from === selectedCity || edge.to === selectedCity;
    const relation = routeRelation(state, a!.city, b!.city);
    if (!layers.roads && !(layers.supply && relation !== 'neutral') && !highlight) continue;
    const ax = a!.position[0] * w, ay = a!.position[1] * h, bx = b!.position[0] * w, by = b!.position[1] * h;
    const path = new Path2D(); path.moveTo(ax, ay); path.quadraticCurveTo((ax + bx) / 2 - (by - ay) * .12, (ay + by) / 2 + (bx - ax) * .12, bx, by);
    if (layers.roads) { ctx.strokeStyle = '#75634575'; ctx.lineWidth = 3; ctx.setLineDash(edge.routeKind === 'water' ? [7, 3, 1, 3] : []); ctx.stroke(path); }
    if (layers.supply && relation !== 'neutral') { ctx.strokeStyle = relation === 'supply' ? '#397A6A' : relation === 'truce' ? '#F2E5C6' : '#AC5F4B'; ctx.lineWidth = 1.5; ctx.setLineDash(relation === 'supply' ? [] : [2, 4]); ctx.stroke(path); }
    ctx.setLineDash([]);
  }
  ctx.restore();
  for (const { city, position: [nx, ny] } of places.values()) {
    const x = nx * w, y = ny * h; const rank = cityRank(city); const color = factionColor(state, city.factionId, '#68634F');
    if (layers.forces) { ctx.save(); ctx.fillStyle = '#796849'; ctx.strokeStyle = '#4F4837'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(x - 11, y - 7); ctx.lineTo(x, y - 13); ctx.lineTo(x + 11, y - 7); ctx.lineTo(x + 9, y - 5); ctx.lineTo(x, y - 10); ctx.lineTo(x - 9, y - 5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#CBB582'; ctx.fillRect(x - 8, y - 5, 16, 10); ctx.strokeRect(x - 8, y - 5, 16, 10);
      if (rank === 'capital') { ctx.beginPath(); ctx.moveTo(x - 13, y - 7); ctx.lineTo(x - 13, y - 14); ctx.lineTo(x - 9, y - 14); ctx.lineTo(x - 9, y - 7); ctx.moveTo(x + 9, y - 7); ctx.lineTo(x + 9, y - 14); ctx.lineTo(x + 13, y - 14); ctx.lineTo(x + 13, y - 7); ctx.stroke(); }
      if (rank === 'pass') { ctx.fillRect(x - 11, y - 8, 4, 10); ctx.fillRect(x + 7, y - 8, 4, 10); }
      ctx.restore(); }
    ctx.fillStyle = color; ctx.strokeStyle = '#F6E8C8'; ctx.lineWidth = 1.5; ctx.beginPath(); if (rank === 'pass') { ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath(); } else if (rank === 'capital') ctx.rect(x - 7, y - 7, 14, 14); else ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (selectedCity === city.id) { ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.strokeStyle = '#8C5B36'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}

export function drawMap(ctx: Ctx, state: State, w: number, h: number, selectedCity: string, layers?: StrategicLayers, season?: StrategicSeason) {
  if (state.scenarioId === 'national-campaign' && isV3Ruleset(state.ruleset)) {
    drawV3Atlas(ctx, state, w, h, selectedCity, layers ?? { factions: true, supply: true, forces: true, roads: true }, season ?? 'spring');
    return;
  }
  const national = state.scenarioId === 'national-campaign';
  landscape(ctx, w, h, national);
  const places = new Map(state.cities.map((city, i) => [city.id, { city, position: cityPosition(state, city, i) }]));
  if (national) {
    const labels = [[.30, .215], [.57, .094], [.79, .93], [.37, .69], [.09, .825], [.80, .46]];
    ctx.font = "600 12px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif"; ctx.textAlign = 'center'; ctx.fillStyle = '#EFE7CC';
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
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = "600 12px 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'STSong', 'SimSun', serif";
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
    ctx.fillStyle = factionColor(state, city.factionId, '#56594E');
    if (!neutral) ctx.fill(shape, 'evenodd');
    ctx.stroke(shape);
    if (rank === 'capital') { ctx.fillStyle = neutral ? '#D7CDB8' : '#E7BE6D'; ctx.fillRect(-1.4, -1.4, 2.8, 2.8); }
    ctx.restore();
  }
}
