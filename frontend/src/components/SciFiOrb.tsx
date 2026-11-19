import { JarvisOrb } from 'jarvis-ai-web-animation';

interface SciFiOrbProps {
  /** When true the orb enters the energetic "thinking" state */
  isThinking?: boolean;
  /** Visual size preset from the library */
  size?: 'hero' | 'panel' | 'avatar';
  className?: string;
}

/**
 * Central Iron-Man style particle nebula.
 * Pulses and speeds up when the assistant is thinking / streaming.
 */
export function SciFiOrb({ isThinking = false, size = 'panel', className }: SciFiOrbProps) {
  const px = size === 'hero' ? 380 : size === 'avatar' ? 96 : 220;

  return (
    <div
      className={className}
      style={{
        width: px,
        height: px,
        margin: '0 auto',
      }}
    >
      <JarvisOrb
        size={size}
        state={isThinking ? 'thinking' : 'idle'}
        palette="cyan"
        quality="auto"
        breathing
        breathingIntensity={isThinking ? 1.5 : 1.0}
        interactive={size === 'hero'}
      />
    </div>
  );
}
