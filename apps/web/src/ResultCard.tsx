import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { previewCommandRepeatability } from '@bawang-dalu/core-sim';
import type { Command, State } from '@bawang-dalu/core-sim';
import { commandLabel } from './labels.js';
import { OfficerPortrait } from './assets/OfficerPortrait.js';

export type ResultSnapshot = { command: Command; before: State; after: State; step: number };
const categories: Record<string, { id: string; title: string }> = {
  developFarm: { id: 'farm', title: '耕作' }, developCommerce: { id: 'market', title: '商市' }, tradeFood: { id: 'market', title: '商市' },
  buyFood: { id: 'market', title: '商市' }, sellFood: { id: 'market', title: '商市' }, pacifyCity: { id: 'civic', title: '巡抚' },
  buildDefense: { id: 'civic', title: '修城' }, searchCity: { id: 'recruit', title: '寻访' }, recruitOfficer: { id: 'recruit', title: '招贤' },
  rewardOfficer: { id: 'recruit', title: '赏赐' }, levyTroops: { id: 'military', title: '点兵' }, assignTroops: { id: 'military', title: '调将' },
  moveOfficer: { id: 'military', title: '调将' }, dispatchExpedition: { id: 'military', title: '出征' },
};
const fields = ['farm', 'commerce', 'order', 'defense', 'garrison', 'food', 'gold', 'population'] as const;
const labels: Record<(typeof fields)[number], string> = { farm: '农田', commerce: '商贸', order: '民忠', defense: '城防', garrison: '守军', food: '粮草', gold: '金帛', population: '人口' };

function cityFor(state: State, command: Command) {
  const id = 'cityId' in command ? command.cityId : 'sourceCityId' in command ? command.sourceCityId : '';
  return state.cities.find((city) => city.id === id);
}

function illustration(scene: string) {
  return <svg className="result-illustration" viewBox="0 0 180 76" role="img" aria-label={`${categories[scene]?.title ?? '用计'}插画`}>
    <defs><linearGradient id={`sky-${scene}`} x2="0" y2="1"><stop stopColor="#9CB0A6" /><stop offset=".58" stopColor="#D8D2B5" /><stop offset="1" stopColor="#E6D5AD" /></linearGradient><linearGradient id={`hill-${scene}`} x2="0" y2="1"><stop stopColor="#78866A" /><stop offset="1" stopColor="#4D604C" /></linearGradient><linearGradient id={`gold-${scene}`} x2="0" y2="1"><stop stopColor="#E7CD91" /><stop offset="1" stopColor="#8D6B39" /></linearGradient></defs>
    <path d="M0 0H180V76H0Z" fill={`url(#sky-${scene})`} />
    <path d="M0 48Q26 27 54 43T104 39T180 43V76H0Z" fill="#90977A" opacity=".55" />
    <path d="M0 56Q40 34 78 53T180 46V76H0Z" fill={`url(#hill-${scene})`} />
    <path d="M6 25q10-7 19 0 8-6 16 0M116 20q9-6 17 0 8-5 15 0" fill="none" stroke="#F1EAD5" strokeWidth="2" opacity=".66" />
    <path d="M0 69Q35 59 70 68T140 67T180 64V76H0Z" fill="#36493D" opacity=".55" />
    <path d="M8 55H172M18 64H156" stroke="#D2B66F" strokeWidth="2" opacity=".75" />
    {scene === 'farm' && <><path d="M22 54L46 31l20 23m16 0 20-27 18 27m8 0 18-17 16 17" fill="none" stroke="#C6A15B" strokeWidth="3" /><path d="M51 31v22m50-27v27" stroke="#F4E6C5" strokeWidth="2" /></>}
    {scene === 'market' && <><path d="M38 54V28h62v26m-70-26h78L90 12Z" fill="#B08752" stroke="#25271F" strokeWidth="2" /><path d="M54 36h9v12h-9zm24 0h9v12h-9zm24 0h9v12h-9z" fill="#D8C89F" /></>}
    {scene === 'civic' && <><path d="M35 54V31h110v23M29 31l61-20 61 20" fill="#827B60" stroke="#F4E6C5" strokeWidth="2" /><path d="M54 31v22m36-22v22m36-22v22" stroke="#25271F" strokeWidth="5" /></>}
    {scene === 'recruit' && <><path d="M48 54V27h84v27M40 27h100L90 11Z" fill="#8E7652" stroke="#F4E6C5" strokeWidth="2" /><path d="M74 54V35h32v19" fill="#25271F" /><circle cx="90" cy="22" r="5" fill="#B3473C" /></>}
    {scene === 'military' && <><path d="M90 56V12m0 4 38 9-38 8" fill="none" stroke="#F4E6C5" strokeWidth="3" /><path d="M38 56h104m-80 0 28-13 28 13" fill="none" stroke="#C6A15B" strokeWidth="3" /><path d="M138 18l6-5" stroke="#B3473C" strokeWidth="3" /></>}
    {scene === 'other' && <><path d="M60 48Q85 14 120 22Q104 36 124 48Q91 57 60 48Z" fill="#C6A15B" /><path d="M60 48 40 59m60-15 23 12" stroke="#F4E6C5" strokeWidth="3" /><path d="M128 52l18-20m-15 20 22 5" stroke="#25271F" strokeWidth="2" /></>}
    <path d="M1 1H179V75H1Z" fill="none" stroke={`url(#gold-${scene})`} strokeWidth="2" />
  </svg>;
}

export function ResultCard({ result, onCommand, onReselect, onDismiss, onNextStep }: {
  result: ResultSnapshot; onCommand: (command: Command) => void; onReselect: () => void; onDismiss: () => void; onNextStep: (dock: 'personnel' | 'military', action: 'recruit-officer' | 'expedition') => void;
}) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { if (document.querySelector('dialog[open]')) return; if (event.target instanceof Element && event.target.closest('select')) return; event.preventDefault(); event.stopImmediatePropagation(); onDismiss(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onDismiss]);
  const { command, before, after, step } = result;
  const category = categories[command.type] ?? { id: 'other', title: '用计' };
  const beforeCity = cityFor(before, command);
  const afterCity = cityFor(after, command);
  const officerId = 'officerId' in command ? command.officerId : 'commanderId' in command ? command.commanderId : undefined;
  const officer = officerId ? after.officers.find((item) => item.id === officerId) : undefined;
  const repeat = previewCommandRepeatability(after, command);
  const repeatEligible = ['developFarm', 'developCommerce', 'pacifyCity', 'buildDefense'].includes(command.type);
  const factionId = 'factionId' in command ? command.factionId : before.activeFactionId;
  const remainingBefore = before.factions.find((item) => item.id === factionId)?.commandsRemaining ?? 0;
  const remainingAfter = after.factions.find((item) => item.id === factionId)?.commandsRemaining ?? 0;
  const searchEvent = command.type === 'searchCity'
    ? [...after.events].reverse().find((event) => event.type === 'event-search-empty' && event.step === step)
    : undefined;
  const searchCityName = typeof searchEvent?.clueCityId === 'string' ? after.cities.find(({ id }) => id === searchEvent.clueCityId)?.name : undefined;
  const foundOfficer = command.type === 'searchCity' && after.events.some((event) => event.type === 'event-officer-discovered' && event.step === step);
  const nextStep = command.type === 'searchCity' && (foundOfficer || searchCityName) ? { label: '前往登庸在野', dock: 'personnel' as const, action: 'recruit-officer' as const }
    : command.type === 'recruitOfficer' ? { label: '继续登庸在野', dock: 'personnel' as const, action: 'recruit-officer' as const }
      : command.type === 'levyTroops' || command.type === 'refillCityTroops' ? { label: '前往出征攻城', dock: 'military' as const, action: 'expedition' as const } : null;
  const card = <section className="result-card" data-testid="result-card" data-scene={category.id} data-step={step} aria-label="指令结果">
    <div className="result-art">{illustration(category.id)}{officer && <OfficerPortrait officer={officer} size={56} />}</div>
    <div className="result-copy"><div className="result-heading"><strong>{category.title} · {commandLabel(command.type)}</strong><button type="button" data-testid="result-dismiss" aria-label="收起结果" onClick={onDismiss}>收起</button></div>
      {searchEvent && <aside className="search-clue" data-testid="search-clue"><strong>寻访回报</strong><span>实付 {typeof searchEvent.paidGold === 'number' ? searchEvent.paidGold : 20} 金</span>{typeof searchEvent.refundGold === 'number' && searchEvent.refundGold > 0 && <span>返还 {searchEvent.refundGold} 金</span>}{searchCityName && <span>情报线索：{searchCityName} 尚有未访名士</span>}{typeof searchEvent.clueMessage === 'string' && <span>当前无可核线索</span>}</aside>}
      {command.type === 'levyTroops' && beforeCity && afterCity && <p data-testid="result-levy-summary">实际征募量 {afterCity.garrison - beforeCity.garrison} · 民忠变化 {(afterCity.order ?? 0) - (beforeCity.order ?? 0)}</p>}
      {beforeCity && afterCity && <div className="result-values">{fields.map((field) => {
        const oldValue = beforeCity[field] ?? 0; const newValue = afterCity[field] ?? 0; const delta = newValue - oldValue;
        return <span key={field} data-testid={`result-delta-${field}`}><span>{labels[field]} {oldValue} → {newValue}</span>{' '}<b>{delta > 0 ? `+${delta}` : delta}</b></span>;
      })}</div>}
      <p className="result-costs"><span data-testid="result-command-cost">耗令 {Math.max(0, remainingBefore - remainingAfter)}</span><span data-testid="result-command-remaining">余令 {remainingAfter}</span></p>
      {repeatEligible ? <><button type="button" data-testid="repeat-command" disabled={!repeat.repeatable} onClick={() => onCommand(command)}>再行此令</button>
        {!repeat.repeatable && <p className="repeat-reason" data-testid="repeat-reason">不可重复：{repeat.reason}</p>}</>
        : <button type="button" data-testid="reselect-command" onClick={onReselect}>重新选择</button>}
      {nextStep && <button type="button" data-testid="result-next-step" onClick={() => onNextStep(nextStep.dock, nextStep.action)}>{nextStep.label}</button>}
    </div>
  </section>;
  return typeof document === 'undefined' ? card : createPortal(card, document.body);
}
