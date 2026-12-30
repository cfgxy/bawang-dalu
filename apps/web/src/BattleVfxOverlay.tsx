import { useEffect, useRef } from 'react';
import type { CombatSequence } from './combatSequence.js';
import { FONT_STACK } from './fonts.js';

const ink = { gold: '#F0D36C', ember: '#D97849', water: '#75C8CE', jade: '#82CBA0', violet: '#B497D5', white: '#FFF5D4', smoke: '#84918C' };
export function BattleVfxOverlay({ sequence }: { sequence: CombatSequence }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const bounds = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(bounds.width * ratio); canvas.height = Math.round(bounds.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 0 : sequence.durationMs;
    let frame = 0, started = 0;
    const sx = ((sequence.from.x + .5) / sequence.cols) * bounds.width;
    const sy = ((sequence.from.y + .5) / sequence.rows) * bounds.height;
    const tx = ((sequence.to.x + .5) / sequence.cols) * bounds.width;
    const ty = ((sequence.to.y + .5) / sequence.rows) * bounds.height;
    const tactic = sequence.tacticId;
    const paint = (now: number) => {
      if (!started) started = now;
      const p = duration ? Math.min(1, (now - started) / duration) : 1;
      const fade = reduced ? .95 : 1 - p;
      ctx.clearRect(0, 0, bounds.width, bounds.height);
      if (!sequence.success) {
        ctx.globalAlpha = reduced ? .94 : fade;
        ctx.fillStyle = ink.smoke; ctx.beginPath(); ctx.ellipse(tx, ty - p * 10, 26 + p * 22, 12 + p * 14, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ink.white; ctx.font = `700 14px ${FONT_STACK}`; ctx.fillText(`计未成 · 尚余体力 ${sequence.staminaAfter}`, Math.min(bounds.width - 190, tx + 10), Math.max(22, ty - 22));
      } else if (sequence.isGateTarget) {
        ctx.globalAlpha = fade; ctx.strokeStyle = ink.gold; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(tx, ty, 12 + p * 55, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + p; ctx.fillStyle = ink.ember; ctx.fillRect(tx + Math.cos(a) * (8 + 28 * p), ty + Math.sin(a) * (8 + 28 * p), 4, 4); }
        if (sequence.gateBroken) { ctx.globalAlpha = Math.max(.65, fade); ctx.fillStyle = ink.white; ctx.font = `700 20px ${FONT_STACK}`; ctx.fillText('城门告破！', tx - 45, ty - 34); }
      } else if (tactic === 'battleBorrowWind') {
        ctx.globalAlpha = fade; ctx.strokeStyle = ink.water; ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(tx - 48 + p * 18, ty - 18 + i * 12); ctx.bezierCurveTo(tx - 20, ty - 26 + i * 12, tx + 12, ty + 4 + i * 12, tx + 44 - p * 12, ty - 12 + i * 12); ctx.stroke(); }
      } else if (sequence.recovered > 0 && (tactic === 'tactic-heal' || tactic === 'battleUseItem')) {
        ctx.globalAlpha = fade; ctx.strokeStyle = ink.jade; ctx.fillStyle = ink.jade; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(tx, ty, 18 + p * 34, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(tx - 14, ty); ctx.lineTo(tx + 14, ty); ctx.moveTo(tx, ty - 14); ctx.lineTo(tx, ty + 14); ctx.stroke();
        ctx.font = `700 16px ${FONT_STACK}`; ctx.fillText(`+${sequence.recovered} 伤兵归队`, Math.min(bounds.width - 170, tx + 12), Math.max(24, ty - 28 - p * 18));
      } else if (tactic) {
        const color = tactic === 'tactic-fire' ? ink.ember : tactic === 'tactic-flood' || tactic === 'battleQuenchWater' || tactic === 'battleDouseFire' ? ink.water : tactic === 'tactic-rally' ? ink.gold : tactic === 'tactic-heal' || tactic === 'battleUseItem' ? ink.jade : tactic === 'tactic-repair' ? ink.white : tactic === 'tactic-disrupt' || tactic === 'tactic-feint' ? ink.violet : ink.ember;
        ctx.globalAlpha = fade; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3;
        if (tactic === 'tactic-fire') { ctx.beginPath(); ctx.moveTo(tx - 60, ty + 18); ctx.quadraticCurveTo(tx - 25, ty - 38 - p * 12, tx, ty + 4); ctx.quadraticCurveTo(tx + 35, ty - 44, tx + 60, ty + 18); ctx.stroke(); }
        else if (tactic === 'tactic-flood') { for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(tx, ty, 10 + p * 22 + i * 9, Math.PI * .1, Math.PI * .9); ctx.stroke(); } }
        else if (tactic === 'tactic-ambush') { for (const sign of [-1, 1]) { ctx.beginPath(); ctx.moveTo(tx + sign * 36, ty - 18); ctx.lineTo(tx, ty); ctx.lineTo(tx + sign * 36, ty + 18); ctx.stroke(); } }
        else if (tactic === 'tactic-rockfall') { ctx.beginPath(); ctx.moveTo(tx, ty - 62 + 62 * p); ctx.lineTo(tx - 18, ty - 30 + 30 * p); ctx.lineTo(tx + 15, ty - 30 + 30 * p); ctx.closePath(); ctx.fill(); }
        else if (tactic === 'tactic-repair') { ctx.beginPath(); ctx.arc(tx, ty, 25, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(tx - 15, ty); ctx.lineTo(tx + 15, ty); ctx.moveTo(tx, ty - 15); ctx.lineTo(tx, ty + 15); ctx.stroke(); }
        else if (tactic === 'tactic-heal' || tactic === 'battleUseItem') { ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(tx - 14, ty); ctx.lineTo(tx + 14, ty); ctx.moveTo(tx, ty - 14); ctx.lineTo(tx, ty + 14); ctx.stroke(); }
        else if (tactic === 'tactic-rally') { for (let i = 0; i < 7; i++) { const a = i * Math.PI * 2 / 7; ctx.beginPath(); ctx.arc(tx + Math.cos(a) * 25, ty + Math.sin(a) * 25, 3, 0, Math.PI * 2); ctx.fill(); } }
        else if (tactic === 'tactic-disrupt') { for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(tx, ty, 12 + i * 8, 5 + i * 4, i * .4, 0, Math.PI * 2); ctx.stroke(); } }
        else if (tactic === 'tactic-feint') { for (let i = -1; i <= 1; i++) { const fx = tx + i * 13; ctx.beginPath(); ctx.moveTo(fx, ty + 18); ctx.lineTo(fx, ty - 18); ctx.lineTo(fx + 14, ty - 12); ctx.lineTo(fx, ty - 5); ctx.stroke(); } }
        else if (tactic === 'battleQuenchWater' || tactic === 'battleDouseFire') { ctx.beginPath(); ctx.arc(tx, ty, 12 + p * 38, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(tx - 35, ty); ctx.quadraticCurveTo(tx, ty - 20, tx + 35, ty); ctx.stroke(); }
        else { ctx.beginPath(); ctx.arc(tx, ty, 9 + p * 38, 0, Math.PI * 2); ctx.stroke(); }
      } else if (sequence.attackerTroopType === '弓兵' || sequence.attackerTroopType === '水师') {
        ctx.globalAlpha = fade; ctx.strokeStyle = sequence.attackerTroopType === '水师' ? ink.water : ink.gold; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) { const offset = (i - 1) * 12; const x = sx + (tx - sx) * p, y = sy + (ty - sy) * p - Math.sin(p * Math.PI) * 42 + offset; ctx.beginPath(); ctx.moveTo(x - 12, y - 3); ctx.lineTo(x, y); ctx.lineTo(x - 12, y + 3); ctx.stroke(); }
      } else {
        const x = sx + (tx - sx) * Math.min(1, p * 1.35), y = sy + (ty - sy) * Math.min(1, p * 1.35);
        ctx.globalAlpha = fade; ctx.strokeStyle = ink.gold; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(x, y); ctx.stroke();
        ctx.beginPath(); ctx.arc(tx, ty, 8 + p * 30, -.8, 1.2); ctx.stroke();
        if (!reduced && p > .55 && p < .62) { ctx.fillStyle = '#FFF9E8'; ctx.globalAlpha = .6; ctx.fillRect(0, 0, bounds.width, bounds.height); }
      }
      if (sequence.counterDamage > 0 && p > .42) { ctx.globalAlpha = fade; ctx.strokeStyle = ink.ember; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(sx, sy); ctx.stroke(); }
      if (sequence.chainAssists > 0) { ctx.globalAlpha = fade; ctx.strokeStyle = ink.water; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 60, ty - 32); ctx.stroke(); ctx.setLineDash([]); }
      if (sequence.damage > 0 && p > .15) { ctx.globalAlpha = fade; ctx.fillStyle = ink.white; ctx.font = `700 16px ${FONT_STACK}`; ctx.fillText(`−${sequence.damage} 兵`, tx + 10, ty - 18 - p * 18); }
      if (sequence.triggeredTraits.length) { ctx.globalAlpha = fade; ctx.fillStyle = ink.gold; ctx.font = `700 12px ${FONT_STACK}`; ctx.fillText(sequence.triggeredTraits.join(' · '), 12, 22); }
      ctx.globalAlpha = 1;
      if (p < 1) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [sequence]);
  return <canvas ref={ref} className="battle-vfx-overlay" aria-hidden="true" />;
}
