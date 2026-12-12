import { useRef, type ReactNode } from 'react';

interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
}

/**
 * Inspired by React Bits SpotlightCard (https://reactbits.dev/components/spotlight-card).
 * Uses direct CSS variable mutation on pointer move so hover tracking causes zero React re-renders.
 */
export function SpotlightCard({
  children,
  className = '',
  spotlightColor = 'rgba(45, 212, 191, 0.14)',
}: SpotlightCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spotlight-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--spotlight-y', `${e.clientY - rect.top}px`);
    el.style.setProperty('--spotlight-opacity', '1');
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--spotlight-opacity', '0');
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={
        {
          '--spotlight-x': '50%',
          '--spotlight-y': '50%',
          '--spotlight-opacity': '0',
          '--spotlight-color': spotlightColor,
        } as React.CSSProperties
      }
      className={`group relative overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111827]/80 backdrop-blur-md transition-colors duration-300 hover:border-slate-700/80 ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px rounded-2xl transition-opacity duration-300"
        style={{
          opacity: 'var(--spotlight-opacity)',
          background:
            'radial-gradient(420px circle at var(--spotlight-x) var(--spotlight-y), var(--spotlight-color), transparent 70%)',
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}
