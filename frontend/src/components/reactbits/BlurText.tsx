import { motion } from 'motion/react';
import { useMemo } from 'react';

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
  stepDelay?: number;
}

/**
 * Inspired by React Bits BlurText (https://reactbits.dev/text-animations/blur-text).
 * Smoothly transitions words from blurred/translucent into crisp focus on mount.
 */
export function BlurText({
  text,
  className = '',
  delay = 0,
  stepDelay = 0.06,
}: BlurTextProps) {
  const words = useMemo(() => text.split(' '), [text]);

  return (
    <span className={`inline-flex flex-wrap gap-x-[0.28em] ${className}`}>
      {words.map((word, idx) => (
        <motion.span
          key={`${word}-${idx}`}
          initial={{ opacity: 0, y: 10, filter: 'blur(8px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{
            duration: 0.45,
            delay: delay + idx * stepDelay,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="inline-block will-change-[transform,opacity,filter]"
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}
