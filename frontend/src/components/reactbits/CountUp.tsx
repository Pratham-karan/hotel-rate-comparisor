import { useEffect, useRef, useState } from 'react';

interface CountUpProps {
  to: number;
  durationMs?: number;
  decimals?: number;
  prefix?: string;
  className?: string;
}

/**
 * Inspired by React Bits CountUp (https://reactbits.dev/text-animations/count-up).
 * Uses requestAnimationFrame with cubic ease-out for lag-free numeric transitions.
 */
export function CountUp({
  to,
  durationMs = 520,
  decimals = 0,
  prefix = '',
  className = '',
}: CountUpProps) {
  const [displayValue, setDisplayValue] = useState<number>(to);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startValue = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(startValue + (to - startValue) * eased);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setDisplayValue(to);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [to, durationMs]);

  const formatted =
    decimals > 0 ? displayValue.toFixed(decimals) : Math.round(displayValue).toLocaleString();

  return (
    <span className={className}>
      {prefix}
      {formatted}
    </span>
  );
}
