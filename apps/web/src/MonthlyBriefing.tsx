import type { Ref } from 'react';
import type { Briefing } from './briefing.js';

export function briefingItems(items: readonly string[]) {
  return { visible: items.slice(0, 5), more: items.slice(5) };
}

function ReportList({ items, empty }: { items: string[]; empty: string }) {
  const { visible, more } = briefingItems(items);
  if (!visible.length) return <p>{empty}</p>;
  return <><ul>{visible.map((item, index) => <li key={index}>{item}</li>)}</ul>
    {more.length > 0 && <details><summary>展开其余 {more.length} 项</summary><ul>{more.map((item, index) => <li key={index}>{item}</li>)}</ul></details>}
  </>;
}

export function MonthlyBriefing({ briefing, detailsRef, onOpenChronicle }: { briefing: Briefing; detailsRef: Ref<HTMLDetailsElement>; onOpenChronicle?: () => void }) {
  return <section data-testid="monthly-brief"><button type="button" data-testid="btn-recent-chronicle" onClick={onOpenChronicle}>近三月战报</button><details className="monthly-briefing" data-testid="monthly-briefing" ref={detailsRef}>
    <summary>月度天下军情简报 <span className="muted">· {briefing.count} 项</span></summary>
    <section><h3>本月结论</h3><p>{briefing.conclusion}</p></section>
    <section><h3>领土变化</h3><ReportList items={briefing.territory} empty="本期暂无城池易手。" /></section>
    <section><h3>关键战报</h3><ReportList items={briefing.battles} empty="本期暂无他国交兵。" /></section>
    <section><h3>政治与人事</h3><ReportList items={briefing.politics} empty="本期暂无新动向。" /></section>
    <section><h3>玩家风险</h3><ul>{briefing.risks.map((item) => <li key={item}>{item}</li>)}</ul></section>
    <section><h3>下月建议 <small>可跳过</small></h3>{briefing.suggestions.length ? <ul>
      {briefing.suggestions.map(({ status, text }) => <li data-testid="briefing-suggestion" key={text}><strong>{status}</strong> · {text}</li>)}
    </ul> : <p>暂无建议。</p>}</section>
  </details></section>;
}
