import { JarvisOrb } from 'jarvis-ai-web-animation';

interface SciFiOrbProps {
  /** When true the orb enters the energetic active state */
  isThinking?: boolean;
  /** Also active while TTS is speaking */
  isSpeaking?: boolean;
  /** Visual size preset from the library */
  size?: 'hero' | 'panel' | 'avatar';
  className?: string;
}

/**
 * Central Iron-Man style rotating sphere / particle core.
 * Continuously rotates; pulses harder while thinking or speaking.
 */
export function SciFiOrb({
  isThinking = false,
  isSpeaking = false,
  size = 'panel',
  className,
}: SciFiOrbProps) {
  const active = isThinking || isSpeaking;
  const px = size === 'hero' ? 340 : size === 'avatar' ? 96 : 220;

  return (
    <div
      className={className}
      style={{
        width: px,
        height: px,
        margin: '0 auto',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        perspective: '900px',
      }}
    >
      <style>{`
        @keyframes orb-sphere-spin {
          0%   { transform: rotateY(0deg) rotateX(12deg); }
          100% { transform: rotateY(360deg) rotateX(12deg); }
        }
        @keyframes orb-pulse {
          0%, 100% {
            transform: scale(1);
            filter: brightness(1) saturate(1);
          }
          50% {
            transform: scale(1.07);
            filter: brightness(1.25) saturate(1.2);
          }
        }
        @keyframes orb-glow-breathe {
          0%, 100% { opacity: 0.45; transform: scale(0.92); }
          50%      { opacity: 0.9;  transform: scale(1.08); }
        }
        @keyframes orb-ring-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        @keyframes orb-ring-spin-rev {
          from { transform: rotate(360deg); }
          to   { transform: rotate(0deg); }
        }
      `}</style>

      {/* Outer energy glow */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: '-18%',
          borderRadius: '50%',
          background: active
            ? 'radial-gradient(circle, rgba(103,232,249,0.35) 0%, rgba(34,211,238,0.12) 40%, transparent 70%)'
            : 'radial-gradient(circle, rgba(34,211,238,0.2) 0%, rgba(8,145,178,0.06) 45%, transparent 70%)',
          animation: `orb-glow-breathe ${active ? '1.4s' : '3.2s'} ease-in-out infinite`,
          pointerEvents: 'none',
        }}
      />

      {/* Tilted equatorial rings for sphere feel */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          width: '108%',
          height: '108%',
          borderRadius: '50%',
          border: '1px solid rgba(103,232,249,0.35)',
          boxShadow: '0 0 12px rgba(34,211,238,0.2)',
          transform: 'rotateX(68deg)',
          animation: `orb-ring-spin ${active ? '6s' : '14s'} linear infinite`,
          pointerEvents: 'none',
        }}
      />
      <div
        aria-hidden
        style={{
          position: 'absolute',
          width: '100%',
          height: '100%',
          borderRadius: '50%',
          border: '1px solid rgba(34,211,238,0.25)',
          transform: 'rotateX(68deg) rotateZ(40deg)',
          animation: `orb-ring-spin-rev ${active ? '8s' : '18s'} linear infinite`,
          pointerEvents: 'none',
        }}
      />

      {/* Core sphere: continuous Y rotation + pulse when active */}
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: '50%',
          animation: [
            `orb-sphere-spin ${active ? '9s' : '18s'} linear infinite`,
            active ? 'orb-pulse 1.35s ease-in-out infinite' : 'orb-pulse 3.4s ease-in-out infinite',
          ].join(', '),
          transformStyle: 'preserve-3d',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            overflow: 'hidden',
            boxShadow: active
              ? '0 0 40px rgba(34,211,238,0.55), inset 0 0 30px rgba(103,232,249,0.25)'
              : '0 0 24px rgba(34,211,238,0.3), inset 0 0 20px rgba(34,211,238,0.12)',
            background:
              'radial-gradient(circle at 35% 30%, rgba(165,243,252,0.25), transparent 45%), radial-gradient(circle at 50% 50%, #0c4a6e 0%, #082f49 55%, #020617 100%)',
          }}
        >
          <JarvisOrb
            size={size}
            state={active ? 'thinking' : 'idle'}
            palette="cyan"
            quality="auto"
            breathing
            breathingIntensity={active ? 1.65 : 0.95}
            interactive={false}
          />
        </div>
      </div>
    </div>
  );
}
