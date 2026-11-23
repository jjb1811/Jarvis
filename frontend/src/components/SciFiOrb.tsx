import { JarvisOrb } from 'jarvis-ai-web-animation';

interface SciFiOrbProps {
  isThinking?: boolean;
  isSpeaking?: boolean;
  size?: 'hero' | 'panel' | 'avatar';
  className?: string;
}

/**
 * Golden holographic particle sphere (Iron Man / sci-fi core).
 * Rotates continuously; pulses harder while thinking or speaking.
 */
export function SciFiOrb({
  isThinking = false,
  isSpeaking = false,
  size = 'panel',
  className,
}: SciFiOrbProps) {
  const active = isThinking || isSpeaking;
  const px = size === 'hero' ? 360 : size === 'avatar' ? 96 : 220;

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
        perspective: '1000px',
      }}
    >
      <style>{`
        @keyframes gold-sphere-spin {
          0%   { transform: rotateY(0deg) rotateX(8deg); }
          100% { transform: rotateY(360deg) rotateX(8deg); }
        }
        @keyframes gold-pulse {
          0%, 100% { transform: scale(1);    filter: brightness(1); }
          50%      { transform: scale(1.06); filter: brightness(1.35); }
        }
        @keyframes gold-halo {
          0%, 100% { opacity: 0.5; transform: scale(0.95); }
          50%      { opacity: 0.95; transform: scale(1.1); }
        }
        @keyframes gold-ring {
          from { transform: rotateX(72deg) rotateZ(0deg); }
          to   { transform: rotateX(72deg) rotateZ(360deg); }
        }
        @keyframes gold-ring-rev {
          from { transform: rotateX(72deg) rotateZ(360deg); }
          to   { transform: rotateX(72deg) rotateZ(0deg); }
        }
        @keyframes gold-particle-drift {
          0%   { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

      {/* Outer ember halo */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: '-22%',
          borderRadius: '50%',
          background: active
            ? 'radial-gradient(circle, rgba(251,191,36,0.4) 0%, rgba(245,158,11,0.15) 38%, transparent 68%)'
            : 'radial-gradient(circle, rgba(245,158,11,0.22) 0%, rgba(180,83,9,0.08) 40%, transparent 68%)',
          animation: `gold-halo ${active ? '1.2s' : '3s'} ease-in-out infinite`,
          pointerEvents: 'none',
        }}
      />

      {/* Sparse particle shell */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: '-6%',
          borderRadius: '50%',
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 20% 30%, rgba(253,224,71,0.9), transparent),' +
            'radial-gradient(1px 1px at 70% 20%, rgba(251,191,36,0.8), transparent),' +
            'radial-gradient(1.5px 1.5px at 40% 75%, rgba(252,211,77,0.7), transparent),' +
            'radial-gradient(1px 1px at 85% 60%, rgba(245,158,11,0.9), transparent),' +
            'radial-gradient(1.5px 1.5px at 15% 65%, rgba(253,224,71,0.6), transparent),' +
            'radial-gradient(1px 1px at 55% 15%, rgba(251,191,36,0.75), transparent),' +
            'radial-gradient(1px 1px at 30% 50%, rgba(252,211,77,0.5), transparent),' +
            'radial-gradient(1.5px 1.5px at 75% 80%, rgba(245,158,11,0.7), transparent)',
          animation: `gold-particle-drift ${active ? '12s' : '28s'} linear infinite`,
          pointerEvents: 'none',
          opacity: active ? 1 : 0.75,
        }}
      />

      {/* Equatorial holographic rings */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          width: '112%',
          height: '112%',
          borderRadius: '50%',
          border: '1px solid rgba(251,191,36,0.45)',
          boxShadow: '0 0 14px rgba(245,158,11,0.35)',
          animation: `gold-ring ${active ? '7s' : '16s'} linear infinite`,
          pointerEvents: 'none',
        }}
      />
      <div
        aria-hidden
        style={{
          position: 'absolute',
          width: '102%',
          height: '102%',
          borderRadius: '50%',
          border: '1px solid rgba(252,211,77,0.3)',
          animation: `gold-ring-rev ${active ? '10s' : '22s'} linear infinite`,
          pointerEvents: 'none',
        }}
      />

      {/* Rotating core sphere */}
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: '50%',
          animation: [
            `gold-sphere-spin ${active ? '8s' : '16s'} linear infinite`,
            active ? 'gold-pulse 1.25s ease-in-out infinite' : 'gold-pulse 3.2s ease-in-out infinite',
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
              ? '0 0 50px rgba(251,191,36,0.65), 0 0 90px rgba(245,158,11,0.35), inset 0 0 40px rgba(253,224,71,0.25)'
              : '0 0 30px rgba(245,158,11,0.4), inset 0 0 28px rgba(180,83,9,0.35)',
            background:
              'radial-gradient(circle at 32% 28%, rgba(254,243,199,0.35), transparent 42%), radial-gradient(circle at 50% 50%, #b45309 0%, #78350f 50%, #1c0a00 100%)',
          }}
        >
          {/* Force warm tint over the particle engine */}
          <div
            style={{
              width: '100%',
              height: '100%',
              filter: 'sepia(1) saturate(2.2) hue-rotate(-10deg) brightness(1.15)',
            }}
          >
            <JarvisOrb
              size={size}
              state={active ? 'thinking' : 'idle'}
              palette="cyan"
              quality="auto"
              breathing
              breathingIntensity={active ? 1.7 : 1.0}
              interactive={false}
            />
          </div>
        </div>
      </div>

      {/* Bright center flare */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          width: '18%',
          height: '18%',
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(255,251,235,0.95) 0%, rgba(251,191,36,0.6) 40%, transparent 70%)',
          boxShadow: active
            ? '0 0 30px rgba(253,224,71,0.9)'
            : '0 0 16px rgba(251,191,36,0.6)',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
