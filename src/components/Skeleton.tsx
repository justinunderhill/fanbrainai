/** Pulsing placeholder block for route-level loading states. Purely decorative. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-pitch-800 ${className}`} aria-hidden />;
}
