import { useEffect, useMemo, useRef, useState } from 'react';
import { CUSTOM_FLAG_COLORS, CUSTOM_FLAG_PATTERNS, CUSTOM_RETAINERS, CUSTOM_SITE_CITY_IDS, validateCustomFactionConfig } from '@bawang-dalu/core-sim';
import type { CustomFactionConfig, GameRules } from '@bawang-dalu/core-sim';
import { tacticNameLabel, traitLabel, troopLabel } from './labels.js';

const dimensions = [['martial', '武力'], ['intellect', '智力'], ['command', '统率'], ['defense', '防御'], ['politics', '政治'], ['charisma', '魅力']] as const;
const cityNames: Record<(typeof CUSTOM_SITE_CITY_IDS)[number], string> = {
  'city-004': '濮阳', 'city-008': '晋阳', 'city-012': '柴桑', 'city-016': '新野', 'city-020': '汉中', 'city-024': '寿春',
};
const resourceTierLabel: Record<GameRules['resourceTier'], string> = { tight: '紧缩 90%', standard: '标准 100%', abundant: '丰裕 110%' };
const retainers = { cavalry: '骑从', civil: '治事', archer: '弓从' } as const;
const defaults: CustomFactionConfig = { name: '', flagColor: 0, flagPattern: 0, attributes: { martial: 70, intellect: 70, command: 70, defense: 70, politics: 70, charisma: 70 }, siteCityId: 'city-004', retainers: ['cavalry', 'civil'] };

export function CustomFactionWizard({ gameRules, onStart, onClose }: { gameRules: GameRules; onStart: (config: CustomFactionConfig) => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [config, setConfig] = useState<CustomFactionConfig>(defaults);
  const [history, setHistory] = useState<CustomFactionConfig['attributes'][]>([]);
  const [error, setError] = useState('');
  const composing = useRef(false);
  const validation = useMemo(() => validateCustomFactionConfig(config), [config]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);
  const setAttributes = (attributes: CustomFactionConfig['attributes']) => { setHistory((items) => [...items, config.attributes]); setConfig((item) => ({ ...item, attributes })); };
  const changeAttribute = (key: keyof CustomFactionConfig['attributes'], delta: number) => {
    const value = config.attributes[key] + delta;
    if (value < 50 || value > 90) return;
    const attributes = { ...config.attributes, [key]: value };
    if (delta > 0) {
      const donor = dimensions.find(([other]) => other !== key && attributes[other] > 50)?.[0];
      if (!donor) return;
      attributes[donor] -= 1;
    } else {
      const recipient = dimensions.find(([other]) => other !== key && attributes[other] < 90)?.[0];
      if (!recipient) return;
      attributes[recipient] += 1;
    }
    setAttributes(attributes);
  };
  const toggleRetainer = (key: keyof typeof retainers) => setConfig((item) => {
    if (item.retainers.includes(key)) return { ...item, retainers: item.retainers.filter((value) => value !== key) as CustomFactionConfig['retainers'] };
    return { ...item, retainers: item.retainers.length < 2 ? [item.retainers[0] ?? key, key] : [item.retainers[1]!, key] };
  });
  const next = () => {
    if (step === 0 && !composing.current) { const result = validateCustomFactionConfig(config); if (!result.valid) { setError(result.errors[0] ?? '名称无效'); return; } }
    setError(''); setStep((value) => Math.min(5, value + 1));
  };
  return <div className="custom-wizard-backdrop" data-testid="modal-custom-faction-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
  <section className="custom-wizard" data-testid="modal-custom-faction" role="dialog" aria-modal="true" aria-label="穿越者诸侯">
    <header className="custom-wizard-sticky-header"><div><span className="eyebrow">独立挑战 · 第 {step + 1}／6 步</span><h2>穿越者诸侯</h2></div><button type="button" data-testid="custom-faction-close" onClick={onClose}>关闭</button></header>
    {step === 0 && <section data-testid="custom-step-name"><label className="field">势力与君主名<input data-testid="custom-name-input" value={config.name} maxLength={8} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={(event) => { const name = event.currentTarget.value; composing.current = false; setConfig((item) => ({ ...item, name })); }} onChange={(event) => { const name = event.currentTarget.value; setConfig((item) => ({ ...item, name })); }} /></label><p>请输入 2 至 8 个汉字。</p>{error && <p className="error" role="alert">{error}</p>}</section>}
    {step === 1 && <section data-testid="custom-step-flag"><h3>选择旗色与旗纹</h3><div className="custom-flag-grid">{CUSTOM_FLAG_COLORS.map((color, colorIndex) => CUSTOM_FLAG_PATTERNS.map((pattern, patternIndex) => <button type="button" key={`${colorIndex}-${pattern}`} data-testid={`custom-flag-${colorIndex}-${pattern}`} aria-pressed={config.flagColor === colorIndex && config.flagPattern === patternIndex} onClick={() => setConfig((item) => ({ ...item, flagColor: colorIndex, flagPattern: patternIndex }))}><svg viewBox="0 0 44 30" role="img" aria-label={`${pattern}旗纹`}><path d="M5 3h34v24H5z" fill={`#${color.toString(16).padStart(6, '0')}`} stroke="#222"/><path d={patternIndex === 0 ? 'M8 8h28v14H8z' : `M7 15h30M22 5v20`} stroke="#fff" strokeWidth="2" opacity=".9" /></svg></button>))}</div><p>灰度辨识预览：{config.flagColor + 1} · 旗纹 {config.flagPattern + 1}</p></section>}
    {step === 2 && <section data-testid="custom-step-attributes"><h3>君主六维</h3><p data-testid="custom-points">剩余点数：{420 - Object.values(config.attributes).reduce((sum, value) => sum + value, 0)}</p><div className="custom-attributes">{dimensions.map(([key, label]) => <div key={key}><strong>{label} {config.attributes[key]}</strong><button type="button" aria-label={`${label}减一`} disabled={config.attributes[key] <= 50} onClick={() => changeAttribute(key, -1)}>−</button><button type="button" aria-label={`${label}加一`} disabled={config.attributes[key] >= 90} onClick={() => changeAttribute(key, 1)}>+</button></div>)}</div><button data-testid="custom-attrs-reset" onClick={() => setAttributes(defaults.attributes)}>一键重置</button><button data-testid="custom-attrs-undo" disabled={!history.length} onClick={() => { const previous = history.at(-1); if (previous) { setConfig((item) => ({ ...item, attributes: previous })); setHistory((items) => items.slice(0, -1)); } }}>撤一步</button></section>}
    {step === 3 && <section data-testid="custom-step-site"><h3>选择起始城</h3>{CUSTOM_SITE_CITY_IDS.map((id) => <button type="button" key={id} data-testid={`custom-site-${id}`} aria-pressed={config.siteCityId === id} onClick={() => setConfig((item) => ({ ...item, siteCityId: id }))}>{cityNames[id]}</button>)}<button type="button" data-testid="custom-site-random" onClick={() => setConfig((item) => ({ ...item, siteCityId: CUSTOM_SITE_CITY_IDS[(config.name.length + config.flagColor + config.flagPattern) % CUSTOM_SITE_CITY_IDS.length]! }))}>确定性随机</button></section>}
    {step === 4 && <section data-testid="custom-step-retainers"><h3>选择两名随从</h3>{(Object.keys(retainers) as (keyof typeof retainers)[]).map((key) => { const data = CUSTOM_RETAINERS[key]; return <button type="button" key={key} data-testid={`custom-retainer-${key}`} aria-pressed={config.retainers.includes(key)} onClick={() => toggleRetainer(key)}><strong>{retainers[key]}</strong><span>{troopLabel[data.troopType]} · {data.tacticIds.map((id) => tacticNameLabel[id]).join('、')}</span><small>{data.attributes.join(' / ')} · {traitLabel[data.troopType === 'mobile' ? 'breakthrough' : data.troopType === 'archer' ? 'precision' : 'steadfast']}</small></button>; })}</section>}
    {step === 5 && <section data-testid="custom-step-preview"><h3>{config.name || '未命名势力'}</h3><p>旗色 {config.flagColor + 1} · 旗纹 {config.flagPattern + 1} · 起始城 {config.siteCityId !== 'random' ? cityNames[config.siteCityId] : '确定性随机'}</p><p>{dimensions.map(([key, label]) => `${label} ${config.attributes[key]}`).join(' · ')}</p><p>随从：{config.retainers.map((key) => retainers[key]).join('、')}</p><p>规则：{gameRules.noAgingDeath ? '不老死' : '允许老死'} · {gameRules.noBattleDeath ? '不战死' : '允许战死'} · {resourceTierLabel[gameRules.resourceTier]}</p>{!validation.valid && <p className="error">{validation.errors.join('；')}</p>}</section>}
    <footer className="actions three"><button type="button" disabled={step === 0} onClick={() => { setError(''); setStep((value) => value - 1); }}>上一步</button><button type="button" onClick={onClose}>取消并保留草稿</button>{step < 5 ? <button type="button" className="primary" data-testid="custom-next" onClick={next}>下一步</button> : <button type="button" className="primary" data-testid="btn-custom-start" disabled={!validation.valid} onClick={() => onStart(config)}>建立势力</button>}</footer>
  </section></div>;
}
