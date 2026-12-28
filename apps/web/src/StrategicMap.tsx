import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { City, State } from '@bawang-dalu/core-sim';
import { GameCanvas } from './GameCanvas.js';
import { cityFrontStatus, cityPosition, cityRank, rankLabel } from './strategicMap.js';
import { factionName } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';

function CitySummary({ state, city, id, cardRef, position }: {
  state: State; city: City; id: string; cardRef?: RefObject<HTMLElement | null>; position?: readonly [number, number];
}) {
  const stationed = city.stationedOfficers.flatMap((id) => state.officers.find((officer) => officer.id === id) ?? []);
  const front = cityFrontStatus(state, city);
  return <article ref={cardRef} id={id} className={`city-summary${cardRef ? ' city-hover-card' : ''}`} data-testid={!cardRef || position ? 'city-hover-card' : undefined}
    style={cardRef ? { left: position?.[0], top: position?.[1], visibility: position ? 'visible' : 'hidden' } : undefined}>
    <strong>{city.name} · {rankLabel[cityRank(city)]} · {factionName(state, city.factionId)}</strong>
    <div className="city-summary-facts"><span>守军 <b>{city.garrison}</b></span><span>粮草 <b>{city.food}</b></span><span>金帛 <b>{city.gold}</b></span></div>
    <div className="city-summary-footer"><div className="city-summary-roster" aria-label="驻将">{stationed.slice(0, 3).map((officer) => <span key={officer.id} title={officer.name}><OfficerPortrait officer={officer} size={20} /></span>)}
      {stationed.length > 3 && <span>+{stationed.length - 3}</span>}{!stationed.length && <span>无驻将</span>}</div>
      <p className="front-status" data-front={front.kind}>{front.label}</p></div>
  </article>;
}

type Area = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Area, b: Area) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
function clampAtlasPan(pan: { x: number; y: number }, surface: { width: number; height: number }, world: { width: number; height: number }, zoom = 1) {
  const maxX = Math.max(0, (world.width * zoom - surface.width) / 2);
  const maxY = Math.max(0, (world.height * zoom - surface.height) / 2);
  const minX = -maxX;
  const minY = -maxY;
  return { x: Math.max(minX, Math.min(maxX, pan.x)), y: Math.max(minY, Math.min(maxY, pan.y)) };
}
function placeCard(surface: HTMLElement, anchor: HTMLElement, card: HTMLElement, buttons: HTMLElement[]) {
  const map = surface.getBoundingClientRect(), marker = anchor.getBoundingClientRect();
  const { width: w, height: h } = card.getBoundingClientRect();
  const gap = 8, margin = 12;
  const x = (marker.left + marker.right - w) / 2, y = (marker.top + marker.bottom - h) / 2;
  const right = marker.right + gap, left = marker.left - gap - w, top = marker.top - gap - h, bottom = marker.bottom + gap;
  const clampX = (px: number) => Math.max(map.left + margin, Math.min(map.right - margin - w, px));
  const clampY = (py: number) => Math.max(map.top + margin, Math.min(map.bottom - margin - h, py));
  // Last choice slides along the inward edge instead of placing on another city.
  const inset = marker.left < map.left + map.width / 2 ? right : left;
  const candidates = [[right, top], [left, top], [right, bottom], [left, bottom]] as const;
  const shifts = [0, -8, 8, -16, 16, -24, 24, -40, 40, -56, 56] as const;
  const lanes = [
    ...candidates.map(([x, y]) => shifts.map((shift) => [x, clampY(y + shift)] as const)),
    ...[top, bottom].map((y) => shifts.map((shift) => [clampX(x + shift), y] as const)),
    shifts.flatMap((shift) => [[inset, clampY(y + shift)], [inset === right ? left : right, clampY(y + shift)]] as const),
  ];
  const blockers: Area[] = buttons.map((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    return { left: left - 2, right: right + 2, top: top - (button.getAttribute('aria-pressed') === 'true' ? 15 : 2), bottom: bottom + 2 };
  });
  const cx = map.left + map.width / 2, cy = map.top + map.height / 2;
  blockers.push({ left: cx - 4, right: cx + 4, top: cy - 4, bottom: cy + 4 });
  const fits = (left: number, top: number) => {
    const rect = { left, top, right: left + w, bottom: top + h };
    return left >= map.left + margin && rect.right <= map.right - margin && top >= map.top + margin && rect.bottom <= map.bottom - margin
      && !blockers.some((blocker) => overlaps(rect, blocker));
  };
  const relative = (left: number, top: number) => [left - map.left - surface.clientLeft, top - map.top - surface.clientTop] as const;
  for (const [left, top] of lanes.flat()) if (fits(left, top)) return relative(left, top);
  // Slide the inset lane to the closest free rectangle; obstacle edges give the only useful stops.
  const xs = [clampX(x), ...blockers.flatMap((r) => [r.right, r.left - w]), clampX(-Infinity), clampX(Infinity)];
  const ys = [clampY(y), ...blockers.flatMap((r) => [r.bottom, r.top - h]), clampY(-Infinity), clampY(Infinity)];
  let closest: { left: number; top: number; distance: number } | undefined;
  for (const left of xs) for (const top of ys) {
    if (left < right && left > marker.left - gap - w && top < bottom && top > marker.top - gap - h) continue;
    const distance = Math.hypot(Math.max(0, marker.left - left - w, left - marker.right), Math.max(0, marker.top - top - h, top - marker.bottom));
    if (distance <= 95 && distance < (closest?.distance ?? Infinity) && fits(left, top)) closest = { left, top, distance };
  }
  return closest ? relative(closest.left, closest.top) : null;
}

export function StrategicMap({ state, selectedCity, onCity, onEmptyTap, locked, summaryHost }: {
  state: State; selectedCity: string; onCity: (id: string) => void; onEmptyTap?: () => void; locked: boolean; summaryHost: HTMLDivElement | null;
}) {
  const [hovered, setHovered] = useState('');
  const [focused, setFocused] = useState('');
  const [touch, setTouch] = useState('');
  const [position, setPosition] = useState<readonly [number, number] | null | undefined>();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [worldSize, setWorldSize] = useState({ width: 0, height: 0 });
  const [fontReady, setFontReady] = useState(false);
  const [layers, setLayers] = useState({ factions: true, supply: true, forces: true, roads: true });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ start: Map<number, { x: number; y: number }>; pan: { x: number; y: number }; zoom: number; distance: number; midpoint: { x: number; y: number }; mode: 'pending' | 'drag' | 'pinch'; moved: boolean; empty: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => {
    if (!layersOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setLayersOpen(false); };
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('.atlas-controls')) setLayersOpen(false); };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', outside); };
  }, [layersOpen]);
  useEffect(() => {
    const ready = () => setFontReady(true);
    window.addEventListener('hanmokai-loaded', ready);
    void document.fonts.ready.then(ready);
    return () => window.removeEventListener('hanmokai-loaded', ready);
  }, []);
  const inspected = locked ? '' : hovered || focused || touch;
  const city = state.cities.find((city) => city.id === inspected);
  useLayoutEffect(() => {
    const map = surface.current, floating = card.current;
    if (!map || !floating || !city) return;
    const buttons = Array.from(map.querySelectorAll<HTMLButtonElement>('.city-button'));
    const anchor = buttons.find((button) => button.dataset.city === city.id);
    if (!anchor) return;
    const positionCard = () => setPosition(placeCard(map, anchor, floating, buttons));
    if (touch === city.id) { setPosition(null); return; }
    positionCard();
    const observer = new ResizeObserver(positionCard); observer.observe(map); observer.observe(floating);
    return () => observer.disconnect();
  }, [city, touch, selectedCity]);
  const v3Atlas = true;
  useEffect(() => {
    const clearPointers = () => { pointers.current.clear(); gesture.current = null; };
    window.addEventListener('blur', clearPointers);
    return () => window.removeEventListener('blur', clearPointers);
  }, []);
  useLayoutEffect(() => {
    const element = surface.current;
    if (!element || !v3Atlas) return;
    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      const landscape = width / Math.max(1, height) >= 1.25;
      const worldWidth = landscape ? Math.min(width, Math.max(0, height - 32) * 8 / 5) : Math.round(Math.max(height, 540) * 8 / 5);
      const worldHeight = landscape ? Math.round(worldWidth * 5 / 8) : Math.max(height, 540);
      setWorldSize({ width: worldWidth, height: worldHeight });
      const index = Math.max(0, state.cities.findIndex((item) => item.id === selectedCity));
      const point = cityPosition(state, state.cities[index]!, index);
      setWorldSize({ width: worldWidth, height: worldHeight });
      setPan(landscape ? { x: 0, y: -Math.min(22, Math.max(0, height * .03)) } : clampAtlasPan({ x: width / 2 - point[0] * worldWidth, y: height / 2 - point[1] * worldHeight }, { width, height }, { width: worldWidth, height: worldHeight }, 1));
    };
    resize();
    const observer = new ResizeObserver(resize); observer.observe(element);
    return () => observer.disconnect();
  }, [v3Atlas]);
  const season = state.month < 3 ? 'spring' : state.month < 6 ? 'summer' : state.month < 9 ? 'autumn' : 'winter';
  const toggleLayer = (key: keyof typeof layers) => setLayers((value) => ({ ...value, [key]: !value[key] }));
  const finishPointer = (pointerId: number) => {
    pointers.current.delete(pointerId);
    if (pointers.current.size === 1) {
      const [remainingId, point] = [...pointers.current.entries()][0]!;
      gesture.current = { start: new Map([[remainingId, point]]), pan, zoom, distance: 0, midpoint: point, mode: 'drag', moved: true, empty: false };
    } else if (!pointers.current.size) gesture.current = null;
  };
  return <>
    {v3Atlas && <nav className="atlas-controls" data-testid="atlas-controls" aria-label="舆图控制">
      <button className="atlas-layers-toggle" type="button" data-testid="btn-atlas-layers-toggle" aria-expanded={layersOpen} onClick={() => setLayersOpen((open) => !open)}>图层</button>
      <div className={`atlas-layer-menu${layersOpen ? ' is-open' : ''}`}>
        {(['factions', 'supply', 'forces', 'roads'] as const).map((key) => <button key={key} type="button" data-testid={`layer-${key}`} aria-pressed={layers[key]} onClick={() => toggleLayer(key)}>{({ factions: '势力', supply: '补给', forces: '军势', roads: '道路' })[key]}</button>)}
      </div>
      <span className="atlas-spacer" />
      <button type="button" data-testid="atlas-zoom-out" aria-label="缩小地图" onClick={() => setZoom((value) => Math.max(1, value - .12))}>−</button>
      <button type="button" data-testid="atlas-zoom-in" aria-label="放大地图" onClick={() => setZoom((value) => Math.min(2.2, value + .12))}>＋</button>
      <button type="button" data-testid="atlas-fit" onClick={() => { const box = surface.current?.getBoundingClientRect(); const portrait = box ? box.height > box.width : false; setZoom(portrait ? 1 : box && worldSize.width ? Math.min(box.width / worldSize.width, box.height / worldSize.height) : 1); setPan({ x: 0, y: 0 }); }}>全图</button>
      <button type="button" data-testid="atlas-locate" onClick={() => { const box = surface.current?.getBoundingClientRect(); const index = state.cities.findIndex((item) => item.id === selectedCity); const point = cityPosition(state, state.cities[index] ?? state.cities[0]!, index); setZoom(1); setPan(box ? clampAtlasPan({ x: worldSize.width / 2 - point[0] * worldSize.width, y: worldSize.height / 2 - point[1] * worldSize.height }, box, worldSize) : { x: 0, y: 0 }); }}>定位</button>
    </nav>}
    <div className={`map-art${v3Atlas ? ' atlas-art' : ''}`} ref={surface} data-testid={v3Atlas ? 'atlas' : undefined} data-font-ready={fontReady} data-world-width={v3Atlas ? worldSize.width : undefined} data-world-height={v3Atlas ? worldSize.height : undefined} data-season={season} onPointerLeave={() => setHovered('')}
      onPointerDown={v3Atlas ? (event) => { if ((event.target as Element).closest('.atlas-controls')) return; suppressClickRef.current = false; const empty = !(event.target as Element).closest('.city-button'); pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); const start = new Map(pointers.current); const points = [...pointers.current.values()]; const first = points[0] ?? { x: event.clientX, y: event.clientY }; const second = points[1]; gesture.current = { start, pan, zoom, distance: second ? Math.hypot(second.x - first.x, second.y - first.y) : 0, midpoint: second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first, mode: second ? 'pinch' : 'pending', moved: false, empty }; } : undefined}
      onPointerMove={v3Atlas ? (event) => { if (!pointers.current.has(event.pointerId)) return; pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); const current = gesture.current; const box = event.currentTarget.getBoundingClientRect(); if (!current) return; if (pointers.current.size >= 2) { current.mode = 'pinch'; const [a, b] = [...pointers.current.values()]; if (!a || !b) return; const dist = Math.hypot(b.x - a.x, b.y - a.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; if (current.distance <= 2 || dist <= 2) { current.distance = dist; current.midpoint = mid; current.pan = pan; current.zoom = zoom; return; } const next = Math.max(1, Math.min(2.2, current.zoom * dist / current.distance)); const ax = mid.x - box.left - box.width / 2; const ay = mid.y - box.top - box.height / 2; setZoom(next); setPan(clampAtlasPan({ x: ax - (ax - current.pan.x) * next / current.zoom, y: ay - (ay - current.pan.y) * next / current.zoom }, box, worldSize, next)); if (Math.abs(dist - current.distance) > 8) current.moved = true; return; } const start = current.start.get(event.pointerId); if (!start) return; const dx = event.clientX - start.x, dy = event.clientY - start.y; if (Math.hypot(dx, dy) > 8) { current.mode = 'drag'; current.moved = true; try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer may have ended during capture. */ } } if (current.mode === 'drag') setPan(clampAtlasPan({ x: current.pan.x + dx, y: current.pan.y + dy }, box, worldSize, zoom)); } : undefined}
      onPointerUp={v3Atlas ? (event) => { const current = gesture.current; const point = current?.start.get(event.pointerId); const moved = current?.moved; const wasEmpty = current?.empty; if (moved) { suppressClickRef.current = true; window.setTimeout(() => { suppressClickRef.current = false; }, 0); } else if (!moved && wasEmpty && point && Math.hypot(event.clientX - point.x, event.clientY - point.y) <= 8) { onEmptyTap?.(); window.dispatchEvent(new Event('atlas-empty-tap')); } finishPointer(event.pointerId); } : undefined}
      onPointerCancel={v3Atlas ? (event) => { finishPointer(event.pointerId); } : undefined}
      onLostPointerCapture={v3Atlas ? (event) => { finishPointer(event.pointerId); } : undefined}
      onWheel={v3Atlas ? (event) => { event.preventDefault(); const box = event.currentTarget.getBoundingClientRect(); const next = Math.max(.72, Math.min(1.8, zoom + (event.deltaY < 0 ? .08 : -.08))); const ax = event.clientX - box.left - box.width / 2; const ay = event.clientY - box.top - box.height / 2; setPan({ x: ax - (ax - pan.x) * next / zoom, y: ay - (ay - pan.y) * next / zoom }); setZoom(next); } : undefined}>
      <div className="atlas-world" style={v3Atlas ? { width: worldSize.width || '100%', height: worldSize.height || '100%', left: worldSize.width ? `calc((100% - ${worldSize.width}px) / 2)` : 0, top: worldSize.height ? `calc((100% - ${worldSize.height}px) / 2)` : 0, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` } : undefined}>
      <GameCanvas state={state} selectedCity={selectedCity} {...(v3Atlas ? { layers, season } : {})} />
      <div className="city-overlay" role="group" aria-label="选择城市">
        {state.cities.map((item, index) => {
          const [x, y] = cityPosition(state, item, index);
          const owner = factionName(state, item.factionId);
          return <button type="button" key={item.id} data-testid={`city-btn-${item.id}`} data-city={item.id} data-faction={item.factionId ?? 'neutral'} data-rank={cityRank(item)}
            className="city-button national" data-layer-faction={layers.factions} data-layer-force={layers.forces} style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--faction-ink': item.factionId === state.customFactionMeta?.factionId ? `#${[0xD32F2F, 0x1976D2, 0x388E3C, 0xF57C00, 0x7B1FA2, 0x00838F, 0x5D4037, 0x455A64][state.customFactionMeta.flagColor]!.toString(16).padStart(6, '0')}` : factionColors[owner] } as CSSProperties}
            aria-pressed={selectedCity === item.id} aria-label={`${item.name} · ${rankLabel[cityRank(item)]} · ${owner}`} aria-describedby={city?.id === item.id ? id : undefined}
            disabled={locked} onPointerEnter={(event) => { if (event.pointerType !== 'touch') { setTouch(''); setHovered(item.id); } }} onPointerLeave={() => setHovered('')}
            onPointerDown={(event) => { if (event.pointerType === 'touch') setTouch(item.id); }}
            onFocus={() => setFocused(item.id)} onBlur={() => setFocused('')} onClick={(event) => { if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); suppressClickRef.current = false; return; } onCity(item.id); }}>{item.name}</button>;
        })}
      </div>
      </div>
      {city && <CitySummary state={state} city={city} id={position === null ? `${id}-measure` : id} cardRef={card} {...(position ? { position } : {})} />}
    </div>
    {city && !v3Atlas && position === null && summaryHost && createPortal(<CitySummary state={state} city={city} id={id} />, summaryHost)}
  </>;
}
