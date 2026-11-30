import { Loader2, CheckCircle2, XCircle } from 'lucide-react';
import type { ToolCallInfo } from '../../types';
import { serializeToolCallArguments } from '../../lib/tool-call';
import { toolStepLabel } from '../../lib/tool-labels';
import { ToolCallCard } from './ToolCallCard';

interface Props {
  toolCalls: ToolCallInfo[];
  /** When true, show compact timeline; expand cards for details still available. */
  compact?: boolean;
}

export function ToolTimeline({ toolCalls, compact = true }: Props) {
  if (!toolCalls.length) return null;

  return (
    <div className="mb-3">
      <div
        className="text-[10px] uppercase tracking-[0.12em] font-medium mb-1.5"
        style={{ color: 'var(--color-text-tertiary)' }}
      >
        Steps
      </div>
      <ol className="flex flex-col gap-1.5 mb-2">
        {toolCalls.map((tc, i) => {
          const args = serializeToolCallArguments(tc.arguments);
          const label = toolStepLabel(tc.tool, args);
          const running = tc.status === 'running';
          const err = tc.status === 'error';
          return (
            <li key={tc.id} className="flex items-start gap-2 text-xs">
              <span
                className="mt-0.5 flex items-center justify-center rounded-full shrink-0"
                style={{
                  width: 18,
                  height: 18,
                  fontSize: 10,
                  background: 'var(--color-bg-tertiary)',
                  color: err
                    ? 'var(--color-error)'
                    : running
                      ? 'var(--color-accent)'
                      : 'var(--color-success)',
                }}
              >
                {running ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : err ? (
                  <XCircle size={11} />
                ) : (
                  <CheckCircle2 size={11} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div style={{ color: 'var(--color-text)' }}>
                  <span style={{ color: 'var(--color-text-tertiary)' }}>{i + 1}. </span>
                  {label}
                </div>
                {running && (
                  <div style={{ color: 'var(--color-text-tertiary)', fontSize: 10 }}>
                    Still working on this…
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {!compact && (
        <div className="flex flex-col gap-2">
          {toolCalls.map((tc) => (
            <ToolCallCard key={tc.id} toolCall={tc} />
          ))}
        </div>
      )}
      {compact && (
        <details className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
          <summary className="cursor-pointer select-none">Technical details</summary>
          <div className="flex flex-col gap-2 mt-2">
            {toolCalls.map((tc) => (
              <ToolCallCard key={tc.id} toolCall={tc} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
