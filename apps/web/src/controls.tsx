import type { ReactNode } from 'react';
import type { Command, CommandPreview } from '@bawang-dalu/core-sim';
import { canRunAi, previewSessionCommand, type Session } from './controller.js';
import { reasonLabel } from './labels.js';

export type Issue = { label: string; preview: CommandPreview };
export function CommandButton({ id, label, preview, run }: Issue & { id: string; run: () => void }) {
  return <span className="action-wrap" title={preview.valid ? undefined : reasonLabel(preview.reason)}>
    <button type="button" data-testid={id} disabled={!preview.valid} aria-describedby={preview.valid ? undefined : 'preview-reason'} onClick={run}>{label}</button>
  </span>;
}

export function PreviewReason({ issues, hint }: { issues: Issue[]; hint: string }) {
  const grouped = new Map<string, string[]>();
  for (const { label, preview } of issues) {
    if (preview.valid) continue;
    const message = reasonLabel(preview.reason);
    grouped.set(message, [...(grouped.get(message) ?? []), label]);
  }
  return <div className="preview-reason" id="preview-reason" data-testid="preview-reason" aria-live="polite">
    <span>{hint}</span>
    {[...grouped].map(([reason, labels]) => <div key={reason}><strong>{labels.join('、')}：</strong>{reason}</div>)}
  </div>;
}

export function playerPreview(session: Session, command: Command): CommandPreview {
  if (canRunAi(session)) return { valid: false, reason: 'ai turn' };
  return previewSessionCommand(session, command);
}

export type AiScope = 'step' | 'turn' | 'all';
export type Speed = '1x' | '2x' | 'skip';
export function SpeedControls({ speed, onSpeed, locked }: { speed: Speed; onSpeed: (speed: Speed) => void; locked: boolean }) {
  return <div className="speed-controls" data-testid="speed-controls" role="group" aria-label="演出速度">
    <span>演出</span>{(['1x', '2x', 'skip'] as const).map((item) => <button key={item} data-testid={`speed-${item}`}
      type="button" aria-pressed={item === speed} disabled={locked} onClick={() => onSpeed(item)}>{item === 'skip' ? '跳过' : item.replace('x', '×')}</button>)}
  </div>;
}

export function ManualAiToggle({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  return <label className="manual-ai"><input type="checkbox" data-testid="toggle-manual-ai" checked={checked} disabled={disabled}
    onChange={(event) => onChange(event.currentTarget.checked)} />手动步进 AI</label>;
}

export function AiControls({ session, onAi }: { session: Session; onAi: (scope: AiScope) => void }) {
  if (!canRunAi(session)) return null;
  const modernized = session.state.ruleMode === 'modernized';
  return <div className={`actions ${modernized ? 'three' : 'two'}`}>
    <button className="primary" data-testid="action-ai-step" onClick={() => onAi('step')}>电脑行动一步</button>
    <button data-testid="action-ai-turn" onClick={() => onAi('turn')}>电脑完成回合</button>
    {modernized && <button data-testid="action-ai-skip-all" onClick={() => onAi('all')}>连跳电脑演出</button>}
  </div>;
}

export function SelectField({ id, label, value, change, children }: {
  id: string; label: string; value: string; change: (value: string) => void; children: ReactNode;
}) {
  return <label className="field">{label}<select data-testid={id} value={value} onChange={(event) => change(event.currentTarget.value)}>{children}</select></label>;
}
