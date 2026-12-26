import { useState } from 'react';
import { evaluateRearCities } from '@bawang-dalu/core-sim';
import type { Command, RearDelegationPolicy } from '@bawang-dalu/core-sim';
import type { Session } from './controller.js';
import { playerPreview } from './controls.js';

const policies: readonly RearDelegationPolicy[] = ['grain', 'levy', 'balanced'];
const policyName: Record<RearDelegationPolicy, string> = { grain: '屯粮', levy: '征兵', balanced: '均衡' };

export function RearDelegationPanel({ session, onCommand }: { session: Session; onCommand: (command: Command) => void }) {
  const [policy, setPolicy] = useState<RearDelegationPolicy>('balanced');
  const { state } = session;
  const player = state.factions.find(({ player }) => player);
  if (!player || state.ruleset !== 'v3-p2') return null;
  const assessments = evaluateRearCities(state, player.id);
  const eligible = assessments.filter((item) => item.status === 'eligible');
  const paused = assessments.filter((item) => item.status === 'paused');
  const excluded = assessments.filter((item) => item.status === 'excluded');
  const rows = (items: typeof assessments, title: string) => <section><h3>{title}</h3>{title === '可委任' && !eligible.length && <p className="muted">当前暂无符合条件的后方城池</p>}{items.map((item) => {
    const city = state.cities.find(({ id }) => id === item.cityId)!;
    const assigned = state.rearDelegation?.[city.id];
    const command: Command = assigned ? { type: 'clearRearDelegation', factionId: player.id, cityId: city.id } : { type: 'setRearDelegation', factionId: player.id, cityId: city.id, policy };
    const preview = playerPreview(session, command);
    const skipped = [...session.eventLog].reverse().find((event) => event.type === 'event-rear-delegation-skipped' && event.cityId === city.id);
    return <article className="rear-city" key={city.id} data-testid={`rear-city-${city.id}`}><strong>{city.name}</strong><span>{item.reason}{assigned ? ` · 已委任：${policyName[assigned.policy]}` : ''}</span>{(assigned || item.status !== 'excluded') && <button type="button" data-testid={assigned ? `recall-${city.id}` : `rear-set-${city.id}`} disabled={!preview.valid} onClick={() => onCommand(command)}>{assigned ? '收回' : `指派${policyName[policy]}`}</button>}{skipped && <small data-testid={`rear-skip-${city.id}`}>最近跳过：{String(skipped.reason ?? '条件不符')}</small>}</article>;
  })}</section>;
  const recall: Command = { type: 'clearRearDelegation', factionId: player.id };
  const recallPreview = playerPreview(session, recall);
  return <section className="rear-delegation" data-testid="rear-delegation"><h2>后方城池季委任</h2><p>1/4/7/10 月手动结束后用余令执行，绝不借粮或自动出征。</p><label>方针<select data-testid="rear-policy" value={policy} onChange={(event) => setPolicy(event.currentTarget.value as RearDelegationPolicy)}>{policies.map((item) => <option key={item} value={item}>{policyName[item]}</option>)}</select></label>{rows(eligible, '可委任')}{rows(paused, '已暂停')}{rows(excluded, '排除')}{!eligible.length && !paused.length && !excluded.length && <p>当前暂无符合条件的后方城池</p>}<button type="button" data-testid="rear-recall-all" disabled={!recallPreview.valid || !Object.keys(state.rearDelegation ?? {}).length} onClick={() => onCommand(recall)}>免费收回全部</button></section>;
}

