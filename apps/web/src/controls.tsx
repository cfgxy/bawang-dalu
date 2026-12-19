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

export function AiControls({ session, onAi }: { session: Session; onAi: (scope: 'step' | 'turn') => void }) {
  if (!canRunAi(session)) return null;
  return <div className="actions two">
    <button className="primary" data-testid="action-ai-step" onClick={() => onAi('step')}>电脑行动一步</button>
    <button data-testid="action-ai-turn" onClick={() => onAi('turn')}>电脑完成回合</button>
  </div>;
}

export function SelectField({ id, label, value, change, children }: {
  id: string; label: string; value: string; change: (value: string) => void; children: ReactNode;
}) {
  return <label className="field">{label}<select data-testid={id} value={value} onChange={(event) => change(event.currentTarget.value)}>{children}</select></label>;
}
