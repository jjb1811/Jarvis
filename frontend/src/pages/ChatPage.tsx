import { ChatArea } from '../components/Chat/ChatArea';
import { SystemPanel } from '../components/Chat/SystemPanel';
import { SciFiOrb } from '../components/SciFiOrb';
import { useAppStore } from '../lib/store';
import { useTtsStore } from '../lib/tts';

function MiniBars({ values, active }: { values: number[]; active?: boolean }) {
  return (
    <div className="flex items-end gap-[3px] h-10">
      {values.map((v, i) => (
        <div
          key={i}
          className="flex-1 rounded-sm transition-all duration-500"
          style={{
            height: `${Math.max(12, v)}%`,
            background: active
              ? 'linear-gradient(180deg, #fde68a, #f59e0b)'
              : 'linear-gradient(180deg, rgba(251,191,36,0.7), rgba(180,83,9,0.4))',
            boxShadow: active ? '0 0 8px rgba(245,158,11,0.5)' : 'none',
          }}
        />
      ))}
    </div>
  );
}

function Waveform({ active }: { active?: boolean }) {
  const bars = active
    ? [40, 70, 55, 90, 60, 80, 45, 75, 50, 85, 55, 65]
    : [30, 45, 35, 50, 40, 48, 32, 44, 38, 42, 36, 40];
  return <MiniBars values={bars} active={active} />;
}

function HudPanel({
  title,
  children,
  className = '',
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`relative rounded-md p-3 mb-2.5 ${className}`}
      style={{
        background:
          'linear-gradient(160deg, rgba(20,12,4,0.92) 0%, rgba(10,6,2,0.9) 100%)',
        border: '1px solid rgba(245,158,11,0.22)',
        boxShadow:
          'inset 0 0 20px rgba(245,158,11,0.04), 0 0 18px -6px rgba(245,158,11,0.2)',
      }}
    >
      <span className="absolute top-0 left-0 w-2 h-2 border-t border-l" style={{ borderColor: 'rgba(251,191,36,0.55)' }} />
      <span className="absolute top-0 right-0 w-2 h-2 border-t border-r" style={{ borderColor: 'rgba(251,191,36,0.55)' }} />
      <span className="absolute bottom-0 left-0 w-2 h-2 border-b border-l" style={{ borderColor: 'rgba(251,191,36,0.55)' }} />
      <span className="absolute bottom-0 right-0 w-2 h-2 border-b border-r" style={{ borderColor: 'rgba(251,191,36,0.55)' }} />

      <div
        className="text-[10px] uppercase tracking-[0.22em] mb-2 font-medium flex items-center gap-2"
        style={{ color: '#fbbf24', fontFamily: 'var(--font-hud)' }}
      >
        <span className="w-1 h-1 rounded-full" style={{ background: '#fbbf24', boxShadow: '0 0 6px #f59e0b' }} />
        {title}
      </div>
      {children}
    </div>
  );
}

function Ring({ size, delay, reverse }: { size: number; delay: string; reverse?: boolean }) {
  return (
    <div
      className="absolute rounded-full pointer-events-none"
      style={{
        width: size,
        height: size,
        border: '1px solid rgba(251,191,36,0.22)',
        boxShadow: '0 0 12px rgba(245,158,11,0.1), inset 0 0 12px rgba(245,158,11,0.06)',
        animation: `${reverse ? 'spin-reverse' : 'spin'} ${delay} linear infinite`,
      }}
    >
      <span
        className="absolute rounded-full"
        style={{
          width: 6,
          height: 6,
          background: '#fbbf24',
          boxShadow: '0 0 10px #f59e0b',
          top: -3,
          left: '50%',
          marginLeft: -3,
        }}
      />
    </div>
  );
}

export function ChatPage() {
  const systemPanelOpen = useAppStore((s) => s.systemPanelOpen);
  const streamState = useAppStore((s) => s.streamState);
  const activeId = useAppStore((s) => s.activeId);
  const selectedModel = useAppStore((s) => s.selectedModel);
  const ttsState = useTtsStore((s) => s.state);
  const isThinking =
    streamState.isStreaming && streamState.conversationId === activeId;
  const isSpeaking = ttsState === 'speaking' || ttsState === 'loading';
  const isActive = isThinking || isSpeaking;

  const statusLabel = isThinking
    ? '● PROCESSING'
    : isSpeaking
      ? '● SPEAKING'
      : '● SYSTEMS ONLINE';

  const coreLabel = isThinking ? 'Thinking' : isSpeaking ? 'Speaking' : 'Online';

  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse at 50% 40%, #1a0f05 0%, #0a0604 55%, #030201 100%)',
      }}
    >
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* LEFT */}
        <aside
          className="hidden md:flex flex-col w-[220px] lg:w-[250px] shrink-0 p-3 overflow-y-auto"
          style={{ borderRight: '1px solid rgba(245,158,11,0.12)' }}
        >
          <HudPanel title="System Link">
            <div className="space-y-1.5 text-[11px]" style={{ color: 'rgba(253,230,138,0.75)', fontFamily: 'var(--font-hud)' }}>
              <div className="flex justify-between">
                <span>Backend</span>
                <span style={{ color: '#3ddc97' }}>ONLINE</span>
              </div>
              <div className="flex justify-between">
                <span>State</span>
                <span style={{ color: isActive ? '#fbbf24' : '#fde68a' }}>
                  {isThinking ? 'ACTIVE' : isSpeaking ? 'VOICE' : 'IDLE'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Model</span>
                <span className="truncate max-w-[120px]" style={{ color: '#fef3c7' }}>
                  {selectedModel || '—'}
                </span>
              </div>
            </div>
          </HudPanel>

          <HudPanel title="Power Core">
            <div className="text-[11px] mb-2 flex justify-between" style={{ color: 'rgba(253,230,138,0.7)', fontFamily: 'var(--font-hud)' }}>
              <span>Output</span>
              <span style={{ color: '#fbbf24' }}>{isActive ? '87%' : '34%'}</span>
            </div>
            <div
              className="h-1.5 rounded-full overflow-hidden mb-2"
              style={{ background: 'rgba(245,158,11,0.12)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{
                  width: isActive ? '87%' : '34%',
                  background: 'linear-gradient(90deg, #b45309, #fbbf24)',
                  boxShadow: '0 0 12px rgba(245,158,11,0.6)',
                }}
              />
            </div>
            <Waveform active={isActive} />
          </HudPanel>

          <HudPanel title="Neural Load">
            <MiniBars
              active={isActive}
              values={isActive ? [50, 80, 65, 95, 70, 88, 60, 75] : [25, 40, 30, 45, 35, 42, 28, 38]}
            />
            <div className="mt-2 text-[10px] flex justify-between" style={{ color: 'rgba(253,230,138,0.55)', fontFamily: 'var(--font-hud)' }}>
              <span>LATENCY</span>
              <span>{isThinking ? '…' : 'LOW'}</span>
            </div>
          </HudPanel>

          <HudPanel title="Diagnostics">
            <div className="space-y-1 text-[11px]" style={{ color: 'rgba(253,230,138,0.7)', fontFamily: 'var(--font-hud)' }}>
              <div className="flex justify-between">
                <span>Shields</span>
                <span style={{ color: '#3ddc97' }}>NOMINAL</span>
              </div>
              <div className="flex justify-between">
                <span>Uplink</span>
                <span style={{ color: '#3ddc97' }}>SECURE</span>
              </div>
              <div className="flex justify-between">
                <span>Memory</span>
                <span style={{ color: '#fbbf24' }}>READY</span>
              </div>
            </div>
          </HudPanel>
        </aside>

        {/* CENTER — title + orb share the same center axis */}
        <div className="flex-1 min-w-0 flex flex-col items-center relative">
          {/* Title centered above orb */}
          <div className="shrink-0 w-full flex flex-col items-center pt-4 pb-1 relative">
            <div
              className="text-sm md:text-base font-semibold tracking-[0.55em]"
              style={{
                color: '#fde68a',
                textShadow: '0 0 20px rgba(245,158,11,0.55)',
                fontFamily: 'var(--font-display)',
              }}
            >
              J.A.R.V.I.S
            </div>
            <div
              className="text-[10px] tracking-widest uppercase mt-1"
              style={{ color: 'rgba(253,230,138,0.5)', fontFamily: 'var(--font-hud)' }}
            >
              {statusLabel}
            </div>
          </div>

          <div className="flex-1 w-full flex flex-col items-center justify-center relative">
            <div
              className="absolute pointer-events-none"
              style={{
                width: 520,
                height: 520,
                borderRadius: '50%',
                background:
                  'radial-gradient(circle, rgba(245,158,11,0.16) 0%, rgba(120,53,15,0.06) 40%, transparent 70%)',
              }}
            />

            <div className="relative flex items-center justify-center" style={{ width: 440, height: 440 }}>
              <style>{`
                @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                @keyframes spin-reverse { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
              `}</style>
              <Ring size={420} delay={isActive ? '16s' : '28s'} />
              <Ring size={360} delay={isActive ? '10s' : '18s'} reverse />
              <Ring size={300} delay={isActive ? '7s' : '12s'} />

              <div
                className="absolute rounded-full pointer-events-none"
                style={{
                  width: 440,
                  height: 440,
                  border: '1px dashed rgba(251,191,36,0.14)',
                }}
              />

              <SciFiOrb isThinking={isThinking} isSpeaking={isSpeaking} size="hero" />
            </div>

            <div
              className="mt-1 text-[11px] tracking-[0.35em] uppercase"
              style={{
                color: isActive ? '#fbbf24' : 'rgba(253,230,138,0.65)',
                textShadow: isActive ? '0 0 12px rgba(245,158,11,0.5)' : 'none',
                fontFamily: 'var(--font-hud)',
              }}
            >
              {coreLabel}
            </div>
          </div>
        </div>

        {/* RIGHT — chat */}
        <div
          className="w-full sm:w-[360px] md:w-[400px] lg:w-[430px] shrink-0 flex flex-col min-h-0"
          style={{
            borderLeft: '1px solid rgba(245,158,11,0.15)',
            background:
              'linear-gradient(180deg, rgba(12,8,4,0.94) 0%, rgba(6,4,2,0.96) 100%)',
          }}
        >
          <ChatArea />
        </div>

        {systemPanelOpen && <SystemPanel />}
      </div>

      <div
        className="shrink-0 flex items-center justify-center gap-6 py-2"
        style={{
          borderTop: '1px solid rgba(245,158,11,0.12)',
          background: 'linear-gradient(0deg, rgba(40,24,8,0.45), transparent)',
        }}
      >
        {['Core', 'Link', 'Voice', 'Archive'].map((label) => (
          <div key={label} className="flex flex-col items-center gap-1 opacity-70">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center"
              style={{
                border: '1px solid rgba(251,191,36,0.35)',
                boxShadow: '0 0 10px rgba(245,158,11,0.15)',
                background: 'rgba(245,158,11,0.06)',
              }}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: '#fbbf24', boxShadow: '0 0 8px #f59e0b' }}
              />
            </div>
            <span
              className="text-[9px] tracking-[0.15em] uppercase"
              style={{ color: 'rgba(253,230,138,0.55)', fontFamily: 'var(--font-hud)' }}
            >
              {label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
