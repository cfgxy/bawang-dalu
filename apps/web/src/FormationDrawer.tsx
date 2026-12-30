import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { createBattlePreview, estimateCityDefenseForce } from '@bawang-dalu/core-sim';
import type { City, Command, FormationId, Officer, State } from '@bawang-dalu/core-sim';
import { formationLabel, formationSummary } from './labels.js';
import { paintV3Tile } from './assets/BattleSprites.js';

export function FormationDrawer({ open, state, target, preview, officers, selected, setSelected, formationIds, leaderId,
  onLeader, picked, onPicked, troops, supply, onSupply, command, commandValid, onCommand, onClose }: {
  open: boolean; state: State; target: City | undefined; preview: ReturnType<typeof createBattlePreview> | undefined; officers: Officer[];
  selected: string[]; setSelected: Dispatch<SetStateAction<string[]>>; formationIds: string[]; leaderId: string;
  onLeader: (id: string) => void; picked: FormationId; onPicked: (id: FormationId) => void;
  troops: number; supply: number; onSupply: (value: string) => void; command: Command; commandValid: boolean;
  onCommand: (command: Command) => void; onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open, onClose]);
  useEffect(() => {
    if (!open || !target || !preview) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const map = preview.map;
    const tw = canvas.width / map.width, th = canvas.height / map.height;
    for (const tile of map.tiles) {
      const x = tile.x * tw, y = tile.y * th;
      paintV3Tile(ctx, tile, x, y, tw, th, 1);
      ctx.strokeStyle = '#25271F'; ctx.lineWidth = .7; ctx.strokeRect(x, y, tw, th);
      if (tile.terrain === 'gate') { ctx.fillStyle = '#F4E6C5'; ctx.beginPath(); ctx.arc(x + tw / 2, y + th / 2, 2, 0, Math.PI * 2); ctx.fill(); }
      if (tile.hasWarehouse) { ctx.fillStyle = '#F5C85B'; ctx.beginPath(); ctx.arc(x + tw / 2, y + th / 2, 2.5, 0, Math.PI * 2); ctx.fill(); }
      if ((tile.fuel ?? 0) >= 3) { ctx.fillStyle = '#D07339'; ctx.fillRect(x + tw - 3, y + 1, 2, 2); }
    }
  }, [open, preview, target]);

  if (!open) return null;
  const defense = target ? estimateCityDefenseForce(state, target.id) : undefined;
  const legalDispatch = command.type === 'dispatchExpedition' && commandValid;
  return <div className="formation-drawer" data-testid="formation-drawer">
    <div className="formation-heading"><h3>多将编队</h3><button type="button" data-testid="btn-close-formation" onClick={onClose}>关闭</button></div>
    <div className="formation-picks" role="group" aria-label="出征阵型">{(['fish', 'arrow', 'snake', 'crane', 'round'] as const).map((id) => <button type="button" key={id} data-testid={`formation-pick-${id}`} aria-pressed={picked === id} title={formationSummary[id]} onClick={() => onPicked(id)}>{formationLabel[id]}</button>)}</div>
    <div className="formation-slots">{officers.map((item, index) => <label key={item.id} data-testid={`formation-slot-${index}`} className="check-field">
      <input type="checkbox" checked={selected.includes(item.id)} disabled={!selected.includes(item.id) && selected.length >= 5} onChange={(event) => setSelected(event.currentTarget.checked
        ? [...selected, item.id].slice(0, 5) : selected.filter((id) => id !== item.id))} />{item.name} · {item.troops} 兵
    </label>)}</div>
    <div className="formation-commanders" aria-label="主将选择">{formationIds.map((id) => <button type="button" className="commander-star" data-testid={`formation-commander-${id}`} key={id} aria-pressed={leaderId === id} onClick={() => onLeader(id)}>★ {state.officers.find((item) => item.id === id)?.name}</button>)}</div>
    <div className="formation-power-grid">
      <p data-testid="formation-power-player">己方兵力 {troops} · 战力 {preview?.formationPower ?? 0}</p>
      <p data-testid="formation-power-target">目标守军 {target?.garrison ?? 0} · 战力 {preview?.targetPower ?? 0}</p>
    </div>
    {defense && <div className="city-defense-estimate" data-testid="city-defense-estimate"><strong>{legalDispatch ? '合法出征目标' : '只读侦察 · 友城或非相邻城'}</strong><span>驻将 {defense.stationedOfficers} 人 · 可战兵 {defense.stationedTroops}</span><span>可动员预备兵 {defense.projectedMobilized} · 剩余预备兵 {defense.reserveGarrison}</span><span>城门 {defense.gateCount} · 城防 {defense.wallDefense}</span></div>}
    {target && preview && <div className="formation-map-wrap">
      <canvas ref={canvasRef} data-testid={`battle-map-preview-${target.id}`} className="formation-map-preview" width={180} height={140} aria-label={`${target.name}战场地形预览`} />
      <small>城门 {preview.gateCount} · 粮仓 {preview.warehouseCount} · 高燃格 {preview.highFuelCount}</small>
    </div>}
    <label className="field">编队粮草<input data-testid="formation-supply" type="number" min={1} value={supply} onChange={(event) => onSupply(event.currentTarget.value)} /></label>
    <div className="formation-actions"><button type="button" data-testid="formation-confirm" disabled={!commandValid} onClick={() => { onCommand(command); onClose(); }}>确认出征</button><button type="button" data-testid="formation-cancel" onClick={onClose}>取消</button></div>
  </div>;
}
