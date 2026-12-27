import { Activity, CheckCircle2 } from 'lucide-react';
import { TRAIT_LABEL, type RecentLean, type Trait } from '@/lib/profile-progression';

const TRAIT_TONE: Record<Trait, string> = {
  logic: 'bg-pitch-700 text-chalk',
  chaos: 'bg-pitch-700 text-chalk',
  loyalty: 'bg-pitch-700 text-chalk',
  risk: 'bg-pitch-700 text-chalk',
};

const ORDER: Trait[] = ['logic', 'chaos', 'loyalty', 'risk'];

/**
 * Post-unlock progression: shows how picks made since the profile was last generated lean
 * across the four traits, so the profile reads as evolving rather than frozen. Purely
 * descriptive — it never mutates the AI-generated scores; the regenerate button on the
 * profile card is what actually refreshes them.
 */
export function ProfileProgression({ lean }: { lean: RecentLean }) {
  if (lean.count === 0) {
    return (
      <section className="rounded-3xl bg-pitch-800 p-5">
        <div className="relative flex items-start gap-3">
          <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-gold" />
          <div>
            <h3 className="font-display text-2xl font-extrabold uppercase leading-none">Profile is up to date</h3>
            <p className="mt-1 text-sm text-pitch-200">
              This read reflects every pick you&rsquo;ve made. Predict more matches and your traits will
              shift the next time you regenerate.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const topLabel = lean.top ? TRAIT_LABEL[lean.top] : null;

  return (
    <section className="rounded-3xl bg-pitch-800 p-5">
      <div className="relative">
        <div className="flex items-center gap-2">
          <Activity size={18} className="shrink-0 text-gold" />
          <h3 className="font-display text-2xl font-extrabold uppercase leading-none">
            {lean.count} new {lean.count === 1 ? 'pick' : 'picks'} since this profile
          </h3>
        </div>
        <p className="mt-1 text-sm text-pitch-200">
          {topLabel
            ? `Your recent calls lean ${topLabel}. Regenerate to fold them into your traits.`
            : 'Regenerate to fold your recent calls into your traits.'}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ORDER.map((trait) => {
            const n = lean.byTrait[trait];
            const isTop = trait === lean.top;
            return (
              <div
                key={trait}
                className={`rounded-2xl p-3 ${n > 0 ? TRAIT_TONE[trait] : 'bg-pitch-900 text-pitch-300'} ${isTop ? 'ring-2 ring-inset ring-gold' : ''}`}
              >
                <p className="text-xs font-bold uppercase tracking-wide opacity-80">{TRAIT_LABEL[trait]}</p>
                <p className="mt-1 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-extrabold tabular-nums leading-none">{n}</span>
                  {isTop && <span className="text-xs font-bold uppercase tracking-wide opacity-80">top</span>}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
