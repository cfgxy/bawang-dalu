import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { City, State } from '@bawang-dalu/core-sim';
import { GameCanvas } from './GameCanvas.js';
import { cityPosition, cityRank, neighborId, rankLabel } from './strategicMap.js';
import { factionName } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';

function CitySummary({ state, city, id, cardRef, position }: {
  state: State; city: City; id: string; cardRef?: RefObject<HTMLElement | null>; position?: readonly [number, number];
}) {
  const stationed = city.stationedOfficers.flatMap((id) => state.officers.find((officer) => officer.id === id) ?? []);
  const neighbors = new Set(state.edges.map((edge) => neighborId(edge, city.id)).filter(Boolean));
  const approaching = state.cities.some((other) => neighbors.has(other.id) && other.factionId && other.factionId !== city.factionId
    && !state.diplomacy.some((relation) => relation.status === 'truce' && city.factionId && relation.factionIds.includes(city.factionId) && relation.factionIds.includes(other.factionId!)));
  const supplies = state.cities.some((other) => neighbors.has(other.id) && city.factionId && other.factionId === city.factionId);
  return <article ref={cardRef} id={id} className={`city-summary${cardRef ? ' city-hover-card' : ''}`} data-testid={!cardRef || position ? 'city-hover-card' : undefined}
    style={cardRef ? { left: position?.[0], top: position?.[1], visibility: position ? 'visible' : 'hidden' } : undefined}>
    <strong>{city.name} · {rankLabel[cityRank(city)]} · {factionName(state, city.factionId)}</strong>
    <div className="city-summary-facts"><span>守军 <b>{city.garrison}</b></span><span>粮草 <b>{city.food}</b></span><span>金帛 <b>{city.gold}</b></span></div>
    <div className="city-summary-footer"><div className="city-summary-roster" aria-label="驻将">{stationed.slice(0, 3).map((officer) => <span key={officer.id} title={officer.name}><OfficerPortrait officer={officer} size={20} /></span>)}
      {stationed.length > 3 && <span>+{stationed.length - 3}</span>}{!stationed.length && <span>无驻将</span>}</div>
      <p className="front-status" data-front={approaching ? 'enemy' : supplies ? 'friendly' : 'safe'}>{approaching ? '敌军逼近' : supplies ? '补给中' : '安全'}</p></div>
  </article>;
}

type Area = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Area, b: Area) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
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

export function StrategicMap({ state, selectedCity, onCity, locked, summaryHost }: {
  state: State; selectedCity: string; onCity: (id: string) => void; locked: boolean; summaryHost: HTMLDivElement | null;
}) {
  const [hovered, setHovered] = useState('');
  const [focused, setFocused] = useState('');
  const [touch, setTouch] = useState('');
  const [position, setPosition] = useState<readonly [number, number] | null | undefined>();
  const surface = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const id = useId();
  const inspected = locked ? '' : hovered || focused || touch;
  const city = state.cities.find((city) => city.id === inspected);
  const national = state.scenarioId === 'national-campaign';
  useLayoutEffect(() => {
    const map = surface.current, floating = card.current;
    if (!map || !floating || !city) return;
    const buttons = [...map.querySelectorAll<HTMLButtonElement>('.city-button')];
    const anchor = buttons.find((button) => button.dataset.city === city.id);
    if (!anchor) return;
    const positionCard = () => setPosition(placeCard(map, anchor, floating, buttons));
    if (touch === city.id) { setPosition(null); return; }
    positionCard();
    const observer = new ResizeObserver(positionCard); observer.observe(map); observer.observe(floating);
    return () => observer.disconnect();
  }, [city, touch, selectedCity]);
  return <>
    <div className="map-art" ref={surface} onPointerLeave={() => setHovered('')}>
      <GameCanvas state={state} selectedCity={selectedCity} />
      <div className="city-overlay" role="group" aria-label="选择城市">
        {state.cities.map((item, index) => {
          const [x, y] = cityPosition(state, item, index);
          const owner = factionName(state, item.factionId);
          return <button type="button" key={item.id} data-testid={`city-btn-${item.id}`} data-city={item.id} data-faction={item.factionId ?? 'neutral'} data-rank={cityRank(item)}
            className={`city-button${national ? ' national' : ''}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--faction-ink': factionColors[owner] } as CSSProperties}
            aria-pressed={selectedCity === item.id} aria-label={`${item.name} · ${rankLabel[cityRank(item)]} · ${owner}`} aria-describedby={city?.id === item.id ? id : undefined}
            disabled={locked} onPointerEnter={(event) => { if (event.pointerType !== 'touch') { setTouch(''); setHovered(item.id); } }} onPointerLeave={() => setHovered('')}
            onPointerDown={(event) => { if (event.pointerType === 'touch') setTouch(item.id); }}
            onFocus={() => setFocused(item.id)} onBlur={() => setFocused('')} onClick={() => onCity(item.id)}>{item.name}</button>;
        })}
      </div>
      {city && <CitySummary state={state} city={city} id={position === null ? `${id}-measure` : id} cardRef={card} {...(position ? { position } : {})} />}
    </div>
    {city && position === null && summaryHost && createPortal(<CitySummary state={state} city={city} id={id} />, summaryHost)}
  </>;
}
