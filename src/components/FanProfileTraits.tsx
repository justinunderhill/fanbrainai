import { Gauge } from 'lucide-react';

export type TraitScores = {
  logic_score: number;
  chaos_score: number;
  loyalty_score: number;
  risk_score: number;
};

/** Prediction-trait panel shared by the private profile page and the public share page. */
export function FanProfileTraits({ scores }: { scores: TraitScores }) {
  return (
    <div className="rounded-3xl bg-pitch-800 p-5">
      <div className="mb-4 flex items-center gap-2">
        <Gauge size={18} className="shrink-0 text-gold" />
        <h3 className="font-display text-2xl font-extrabold uppercase leading-none">Prediction traits</h3>
      </div>
      <div className="space-y-3">
        <Metric label="Logic" value={scores.logic_score} tone="emerald" />
        <Metric label="Chaos" value={scores.chaos_score} tone="orange" />
        <Metric label="Loyalty" value={scores.loyalty_score} tone="sky" />
        <Metric label="Risk" value={scores.risk_score} tone="amber" />
      </div>
    </div>
  );
}

export function Metric({ label, value, tone }: { label: string; value: number; tone: 'emerald' | 'orange' | 'sky' | 'amber' }) {
  const clamped = Math.max(0, Math.min(100, value));
  // One solid bar colour in the new look; `tone` stays so callers don't change.
  const toneClass = tone === 'orange' ? 'bg-coral' : 'bg-gold';

  return (
    <div className="rounded-2xl bg-pitch-700 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="font-bold text-gray-200">{label}</p>
        <p className="font-display text-3xl font-extrabold tabular-nums leading-none">{value}</p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-pitch-950">
        <div className={`h-full rounded-full ${toneClass}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}
