interface Props {
  phase: string;
}

export function StreamingDots({ phase }: Props) {
  return (
    <div className="flex items-start gap-2.5 py-2">
      <div className="flex gap-1 mt-1.5 shrink-0">
        <span
          className="w-1.5 h-1.5 rounded-full animate-bounce"
          style={{ background: 'var(--color-accent)', animationDelay: '0ms' }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full animate-bounce"
          style={{ background: 'var(--color-accent)', animationDelay: '150ms' }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full animate-bounce"
          style={{ background: 'var(--color-accent)', animationDelay: '300ms' }}
        />
      </div>
      {phase && (
        <span
          className="text-sm leading-relaxed italic"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          {phase}
        </span>
      )}
    </div>
  );
}
