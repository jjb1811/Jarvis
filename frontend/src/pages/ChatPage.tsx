import { ChatArea } from '../components/Chat/ChatArea';
import { SystemPanel } from '../components/Chat/SystemPanel';
import { SciFiOrb } from '../components/SciFiOrb';
import { useAppStore } from '../lib/store';

function HudPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-lg p-3 mb-3"
      style={{
        background: 'color-mix(in srgb, var(--color-surface) 80%, transparent)',
        border: '1px solid color-mix(in srgb, var(--color-accent) 25%, transparent)',
        boxShadow: '0 0 20px -8px var(--color-accent-glow)',
      }}
    >
      <div
        className="text-[10px] uppercase tracking-[0.2em] mb-2 font-medium"
        style={{ color: 'var(--color-accent)' }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full mr-2"
      style={{
        background: ok ? 'var(--color-success)' : 'var(--color-error)',
        boxShadow: ok
          ? '0 0 8px var(--color-success)'
          : '0 0 8px var(--color-error)',
      }}
    />
  );
}

export function ChatPage() {
  const systemPanelOpen = useAppStore((s) => s.systemPanelOpen);
  const streamState = useAppStore((s) => s.streamState);
  const activeId = useAppStore((s) => s.activeId);
  const selectedModel = useAppStore((s) => s.selectedModel);
  const isThinking =
    streamState.isStreaming && streamState.conversationId === activeId;

  return (
    <div className="flex h-full overflow-hidden">
      {/* LEFT — status / telemetry panels */}
      <aside
        className="hidden lg:flex flex-col w-[240px] shrink-0 p-3 overflow-y-auto"
        style={{ borderRight: '1px solid var(--color-border-subtle)' }}
      >
        <div
          className="text-center text-xs tracking-[0.35em] font-semibold mb-4"
          style={{ color: 'var(--color-accent)' }}
        >
          J.A.R.V.I.S
        </div>

        <HudPanel title="System">
          <div className="space-y-1.5 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <div className="flex items-center">
              <StatusDot ok /> Backend online
            </div>
            <div className="flex items-center">
              <StatusDot ok={!isThinking} />
              {isThinking ? 'Processing…' : 'Idle'}
            </div>
            <div className="flex items-center justify-between">
              <span>Model</span>
              <span className="truncate max-w-[120px]" style={{ color: 'var(--color-text)' }}>
                {selectedModel || '—'}
              </span>
            </div>
          </div>
        </HudPanel>

        <HudPanel title="Core Status">
          <div className="space-y-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <div className="flex justify-between">
              <span>Reactor</span>
              <span style={{ color: 'var(--color-accent)' }}>
                {isThinking ? 'HIGH' : 'STABLE'}
              </span>
            </div>
            <div
              className="h-1.5 rounded-full overflow-hidden"
              style={{ background: 'var(--color-bg-tertiary)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: isThinking ? '85%' : '35%',
                  background: 'linear-gradient(90deg, var(--color-accent), #67e8f9)',
                  boxShadow: '0 0 10px var(--color-accent-glow)',
                }}
              />
            </div>
            <div className="flex justify-between">
              <span>Link</span>
              <span style={{ color: 'var(--color-success)' }}>SECURE</span>
            </div>
          </div>
        </HudPanel>

        <HudPanel title="Activity">
          <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            {isThinking
              ? 'Analyzing request and generating response…'
              : 'Awaiting input. All systems nominal.'}
          </div>
        </HudPanel>
      </aside>

      {/* CENTER — large orb */}
      <div className="flex-1 min-w-0 flex flex-col items-center justify-center relative">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--color-accent) 12%, transparent) 0%, transparent 55%)',
          }}
        />
        <SciFiOrb isThinking={isThinking} size="hero" />
        <div
          className="mt-3 text-[11px] tracking-[0.3em] uppercase"
          style={{ color: 'var(--color-text-tertiary)' }}
        >
          {isThinking ? 'Thinking' : 'Online'}
        </div>
      </div>

      {/* RIGHT — chat thread */}
      <div
        className="w-full sm:w-[380px] md:w-[420px] lg:w-[440px] shrink-0 flex flex-col min-h-0"
        style={{
          borderLeft: '1px solid color-mix(in srgb, var(--color-accent) 18%, transparent)',
          background: 'color-mix(in srgb, var(--color-bg) 92%, transparent)',
        }}
      >
        <ChatArea />
      </div>

      {systemPanelOpen && <SystemPanel />}
    </div>
  );
}
