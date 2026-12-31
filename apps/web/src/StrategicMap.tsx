import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { City, State } from '@bawang-dalu/core-sim';
import { GameCanvas } from './GameCanvas.js';
import { cityFrontStatus, cityPosition, cityRank, rankLabel } from './strategicMap.js';
import { factionName } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';
import type { WorldNews } from './worldNews.js';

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

export function StrategicMap({ state, selectedCity, onCity, onEmptyTap, locked, summaryHost, news = null }: {
  state: State; selectedCity: string; onCity: (id: string) => void; onEmptyTap?: () => void; locked: boolean; summaryHost: HTMLDivElement | null; news?: WorldNews | null;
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
  const worldRef = useRef<HTMLDivElement>(null);
  const committedPanRef = useRef(pan);
  const livePanRef = useRef(pan);
  const liveZoomRef = useRef(zoom);
  const rafIdRef = useRef<number | null>(null);
  const velocityRef = useRef({ x: 0, y: 0 });
  const lastMoveRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const card = useRef<HTMLElement>(null);
  const id = useId();
  const [newsVisible, setNewsVisible] = useState(Boolean(news));
  useEffect(() => { setNewsVisible(Boolean(news)); if (!news) return; const timer = window.setTimeout(() => setNewsVisible(false), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 700 : 1200); return () => window.clearTimeout(timer); }, [news]);
  useEffect(() => { const clear = () => setNewsVisible(false); window.addEventListener('atlas-clear-news', clear); return () => window.removeEventListener('atlas-clear-news', clear); }, []);
  useLayoutEffect(() => { committedPanRef.current = pan; livePanRef.current = pan; liveZoomRef.current = zoom; }, [pan, zoom]);
  const scheduleWorldTransform = () => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      const world = worldRef.current, live = livePanRef.current;
      if (world) world.style.transform = `translate3d(${live.x}px, ${live.y}px, 0) scale(${liveZoomRef.current})`;
    });
  };
  const applyWorldView = (nextPan: { x: number; y: number }, nextZoom: number) => {
    if (rafIdRef.current !== null) { cancelAnimationFrame(rafIdRef.current); rafIdRef.current = null; }
    velocityRef.current = { x: 0, y: 0 };
    livePanRef.current = nextPan;
    liveZoomRef.current = nextZoom;
    committedPanRef.current = nextPan;
    if (worldRef.current) worldRef.current.style.transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
    setZoom(nextZoom);
    setPan(nextPan);
  };
  useEffect(() => () => { if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current); }, []);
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
      const worldWidth = landscape ? Math.min(width, Math.max(0, height - 32) * 8 / 5) : Math.round(Math.max(height * 1.45, 960) * 8 / 5);
      const worldHeight = landscape ? Math.round(worldWidth * 5 / 8) : Math.round(Math.max(height * 1.45, 960));
      const index = Math.max(0, state.cities.findIndex((item) => item.id === selectedCity));
      const point = cityPosition(state, state.cities[index]!, index);
      setWorldSize({ width: worldWidth, height: worldHeight });
      const nextPan = landscape ? { x: 0, y: -Math.min(22, Math.max(0, height * .03)) } : clampAtlasPan({ x: worldWidth / 2 - point[0] * worldWidth, y: worldHeight / 2 - point[1] * worldHeight }, { width, height }, { width: worldWidth, height: worldHeight }, 1);
      applyWorldView(nextPan, landscape ? 1 : zoom);
    };
    resize();
    const observer = new ResizeObserver(resize); observer.observe(element);
    return () => observer.disconnect();
  }, [v3Atlas]);
  const season = state.month < 3 ? 'spring' : state.month < 6 ? 'summer' : state.month < 9 ? 'autumn' : 'winter';
  const toggleLayer = (key: keyof typeof layers) => setLayers((value) => ({ ...value, [key]: !value[key] }));
  const finishPointer = (pointerId: number, allowInertia = false) => {
    pointers.current.delete(pointerId);
    if (pointers.current.size === 1) {
      const [remainingId, point] = [...pointers.current.entries()][0]!;
      gesture.current = { start: new Map([[remainingId, point]]), pan: livePanRef.current, zoom: liveZoomRef.current, distance: 0, midpoint: point, mode: 'drag', moved: true, empty: false };
      lastMoveRef.current = { ...point, at: performance.now() };
    } else if (!pointers.current.size) {
      gesture.current = null;
      if (rafIdRef.current !== null) { cancelAnimationFrame(rafIdRef.current); rafIdRef.current = null; }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const rawVelocity = velocityRef.current;
      const velocityMagnitude = Math.hypot(rawVelocity.x, rawVelocity.y);
      const velocityScale = velocityMagnitude > .4 ? .4 / velocityMagnitude : 1;
      const velocity = { x: rawVelocity.x * velocityScale, y: rawVelocity.y * velocityScale };
      const shouldGlide = allowInertia && !reduced && Math.hypot(velocity.x, velocity.y) > .08;
      if (shouldGlide) {
        let previousAt = performance.now(); const stopAt = previousAt + 140;
        const glide = (now: number) => {
          const dt = Math.min(32, now - previousAt); previousAt = now;
          const decay = Math.max(0, (stopAt - now) / 140);
          const box = surface.current?.getBoundingClientRect();
          if (box) livePanRef.current = clampAtlasPan({ x: livePanRef.current.x + velocity.x * dt * decay, y: livePanRef.current.y + velocity.y * dt * decay }, { width: box.width, height: box.height }, worldSize, liveZoomRef.current);
          const world = worldRef.current, live = livePanRef.current;
          if (world) world.style.transform = `translate3d(${live.x}px, ${live.y}px, 0) scale(${liveZoomRef.current})`;
          if (now < stopAt) rafIdRef.current = requestAnimationFrame(glide);
          else { rafIdRef.current = null; setPan(livePanRef.current); setZoom(liveZoomRef.current); }
        };
        rafIdRef.current = requestAnimationFrame(glide);
      } else { setPan(livePanRef.current); setZoom(liveZoomRef.current); }
    }
  };
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('.atlas-controls')) return;
    suppressClickRef.current = false;
    const empty = !(event.target as Element).closest('.city-button');
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const start = new Map(pointers.current), points = [...pointers.current.values()];
    const first = points[0] ?? { x: event.clientX, y: event.clientY }, second = points[1];
    gesture.current = { start, pan: livePanRef.current, zoom: liveZoomRef.current,
      distance: second ? Math.hypot(second.x - first.x, second.y - first.y) : 0,
      midpoint: second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first,
      mode: second ? 'pinch' : 'pending', moved: false, empty };
    lastMoveRef.current = { x: event.clientX, y: event.clientY, at: performance.now() };
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const previous = pointers.current.get(event.pointerId)!;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current, box = event.currentTarget.getBoundingClientRect();
    if (!current) return;
    const now = performance.now(), last = lastMoveRef.current;
    if (last && now > last.at) velocityRef.current = { x: (event.clientX - last.x) / (now - last.at), y: (event.clientY - last.y) / (now - last.at) };
    lastMoveRef.current = { x: event.clientX, y: event.clientY, at: now };
    if (pointers.current.size >= 2) {
      current.mode = 'pinch';
      const [a, b] = [...pointers.current.values()]; if (!a || !b) return;
      const [startA, startB] = [...current.start.values()]; if (!startA || !startB) return;
      const initialDistance = Math.max(2, Math.hypot(startB.x - startA.x, startB.y - startA.y));
      const dist = Math.hypot(b.x - a.x, b.y - a.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const startMid = { x: (startA.x + startB.x) / 2, y: (startA.y + startB.y) / 2 };
      const nextZoom = Math.max(1, Math.min(2.2, current.zoom * dist / initialDistance));
      const anchorX = (startMid.x - box.left - box.width / 2 - current.pan.x) / current.zoom;
      const anchorY = (startMid.y - box.top - box.height / 2 - current.pan.y) / current.zoom;
      const raw = { x: mid.x - box.left - box.width / 2 - anchorX * nextZoom, y: mid.y - box.top - box.height / 2 - anchorY * nextZoom };
      livePanRef.current = clampAtlasPan(raw, { width: box.width, height: box.height }, worldSize, nextZoom); liveZoomRef.current = nextZoom;
      if (Math.abs(dist - initialDistance) > 6 || Math.hypot(mid.x - startMid.x, mid.y - startMid.y) > 6) current.moved = true;
      scheduleWorldTransform(); return;
    }
    const start = current.start.get(event.pointerId); if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (current.mode === 'pending' && Math.hypot(dx, dy) > 6) {
      current.mode = 'drag'; current.moved = true;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer can end during capture. */ }
    }
    if (current.mode === 'drag') {
      livePanRef.current = clampAtlasPan({ x: current.pan.x + dx, y: current.pan.y + dy }, { width: box.width, height: box.height }, worldSize, liveZoomRef.current);
      scheduleWorldTransform();
    }
    void previous;
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const current = gesture.current, point = current?.start.get(event.pointerId), moved = current?.moved, wasEmpty = current?.empty;
    if (moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    } else if (!cancelled && !moved && wasEmpty && point && Math.hypot(event.clientX - point.x, event.clientY - point.y) <= 6) {
      onEmptyTap?.(); window.dispatchEvent(new Event('atlas-empty-tap'));
    }
    finishPointer(event.pointerId, !cancelled && Boolean(moved));
  };
  return <>
    {v3Atlas && <nav className="atlas-controls" data-testid="atlas-controls" aria-label="舆图控制">
      <button className="atlas-layers-toggle" type="button" data-testid="btn-atlas-layers-toggle" aria-expanded={layersOpen} onClick={() => setLayersOpen((open) => !open)}>图层</button>
      <div className={`atlas-layer-menu${layersOpen ? ' is-open' : ''}`}>
        {(['factions', 'supply', 'forces', 'roads'] as const).map((key) => <button key={key} type="button" data-testid={`layer-${key}`} aria-pressed={layers[key]} onClick={() => toggleLayer(key)}>{({ factions: '势力', supply: '补给', forces: '军势', roads: '道路' })[key]}</button>)}
      </div>
      <span className="atlas-spacer" />
      <button type="button" data-testid="atlas-zoom-out" aria-label="缩小地图" onClick={() => { const nextZoom = Math.max(1, liveZoomRef.current - .12); applyWorldView(livePanRef.current, nextZoom); }}>−</button>
      <button type="button" data-testid="atlas-zoom-in" aria-label="放大地图" onClick={() => { const nextZoom = Math.min(2.2, liveZoomRef.current + .12); applyWorldView(livePanRef.current, nextZoom); }}>＋</button>
      <button type="button" data-testid="atlas-fit" onClick={() => { const box = surface.current?.getBoundingClientRect(); const portrait = box ? box.height > box.width : false; const nextZoom = portrait ? 1 : box && worldSize.width ? Math.min(box.width / worldSize.width, box.height / worldSize.height) : 1; applyWorldView({ x: 0, y: 0 }, nextZoom); }}>全图</button>
      <button type="button" data-testid="atlas-locate" onClick={() => { const box = surface.current?.getBoundingClientRect(); const index = state.cities.findIndex((item) => item.id === selectedCity); const point = cityPosition(state, state.cities[index] ?? state.cities[0]!, index); const nextPan = box ? clampAtlasPan({ x: worldSize.width / 2 - point[0] * worldSize.width, y: worldSize.height / 2 - point[1] * worldSize.height }, box, worldSize) : { x: 0, y: 0 }; applyWorldView(nextPan, 1); }}>定位</button>
    </nav>}
    <div className={`map-art${v3Atlas ? ' atlas-art' : ''}`} ref={surface} data-testid={v3Atlas ? 'atlas' : undefined} data-font-ready={fontReady} data-world-width={v3Atlas ? worldSize.width : undefined} data-world-height={v3Atlas ? worldSize.height : undefined} data-season={season} onPointerLeave={() => setHovered('')}
      onPointerDown={v3Atlas ? handlePointerDown : undefined}
      onPointerMove={v3Atlas ? handlePointerMove : undefined}
      onPointerUp={v3Atlas ? (event) => handlePointerUp(event) : undefined}
      onPointerCancel={v3Atlas ? (event) => handlePointerUp(event, true) : undefined}
      onLostPointerCapture={undefined}
      onWheel={v3Atlas ? (event) => { event.preventDefault(); const box = event.currentTarget.getBoundingClientRect(); const currentZoom = liveZoomRef.current; const currentPan = livePanRef.current; const next = Math.max(.72, Math.min(1.8, currentZoom + (event.deltaY < 0 ? .08 : -.08))); const ax = event.clientX - box.left - box.width / 2; const ay = event.clientY - box.top - box.height / 2; applyWorldView({ x: ax - (ax - currentPan.x) * next / currentZoom, y: ay - (ay - currentPan.y) * next / currentZoom }, next); } : undefined}>
      <div ref={worldRef} className="atlas-world" style={v3Atlas ? { width: worldSize.width || '100%', height: worldSize.height || '100%', left: worldSize.width ? `calc((100% - ${worldSize.width}px) / 2)` : 0, top: worldSize.height ? `calc((100% - ${worldSize.height}px) / 2)` : 0, transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` } : undefined}>
      <GameCanvas state={state} selectedCity={selectedCity} {...(v3Atlas ? { layers, season } : {})} />
      {news && newsVisible && <svg className="world-news-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="news-arrow" markerWidth="5" markerHeight="5" refX="3" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" /></marker></defs>{news.arrows.map((arrow) => { const from = state.cities.find((item) => item.id === arrow.fromCityId), to = state.cities.find((item) => item.id === arrow.toCityId); if (!from || !to) return null; const a = cityPosition(state, from, state.cities.indexOf(from)), b = cityPosition(state, to, state.cities.indexOf(to)); return <line key={`${arrow.fromCityId}-${arrow.toCityId}`} x1={a[0] * 100} y1={a[1] * 100} x2={b[0] * 100} y2={b[1] * 100} />; })}{news.pulse && (() => { const city = state.cities.find((item) => item.id === news.pulse!.cityId); if (!city) return null; const point = cityPosition(state, city, state.cities.indexOf(city)); return <circle cx={point[0] * 100} cy={point[1] * 100} r="2.4" />; })()}</svg>}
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
