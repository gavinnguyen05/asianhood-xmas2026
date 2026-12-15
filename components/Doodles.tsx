// Hand-drawn-ish doodles (the intro sparkles). Deliberately a bit wonky.
type P = { size?: number; className?: string };

const stroke = { stroke: "#141414", strokeWidth: 2.5, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

export function Star({ size = 40, className }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path d="M20 3 L24.5 15 L37 15.5 L27 23.5 L31 36 L20 28.5 L8.5 36.5 L13 23 L3 15.8 L15.5 14.6 Z" fill="#f2c230" {...stroke} />
    </svg>
  );
}
