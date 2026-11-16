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
  return (
    <div
      className={className}
      style={{
        width: size === 'hero' ? 320 : size === 'avatar' ? 96 : 220,
        height: size === 'hero' ? 320 : size === 'avatar' ? 96 : 220,
        margin: '0 auto',
      }}
    >
      <JarvisOrb
        size={size}
        state={isThinking ? 'thinking' : 'idle'}
        palette="cyan"
        quality="auto"
        breathing
        breathingIntensity={isThinking ? 1.4 : 0.9}
        interactive={false}
      />
    </div>
  );
}
