interface ShinyTextProps {
  text: string;
  className?: string;
}

/**
 * Inspired by React Bits ShinyText (https://reactbits.dev/text-animations/shiny-text).
 */
export function ShinyText({ text, className = '' }: ShinyTextProps) {
  return <span className={`shiny-text inline-block font-medium ${className}`}>{text}</span>;
}
