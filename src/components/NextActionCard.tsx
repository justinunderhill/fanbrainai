import Link from 'next/link';
import { ArrowRight, BrainCircuit, Clock3, LogIn, Sparkles, Target } from 'lucide-react';
import type { NextAction, NextActionKind } from '@/lib/next-action';

const ICONS: Record<NextActionKind, React.ComponentType<{ size?: number; className?: string }>> = {
  'signed-out': LogIn,
  'no-picks': Target,
  'under-5-picks': BrainCircuit,
  'pending-results': Clock3,
  'all-settled': Sparkles,
};

export function NextActionCard({ action, className = '' }: { action: NextAction; className?: string }) {
  const Icon = ICONS[action.kind];
  const percent = action.progress ? Math.min(100, Math.round((action.progress.value / action.progress.max) * 100)) : 0;

  return (
    <section className={`rounded-3xl bg-pitch-800 p-4 text-chalk sm:p-5 ${className}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-pitch-600 text-gold">
            <Icon size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wide text-pitch-300">{action.eyebrow}</p>
            <h2 className="mt-0.5 text-lg font-extrabold">{action.title}</h2>
            <p className="mt-1 text-sm text-pitch-200">{action.body}</p>
            {action.progress && (
              <div className="mt-3 max-w-sm">
                <div className="mb-1 flex items-center justify-between text-xs font-bold text-pitch-300">
                  <span>{action.progress.label}</span>
                  <span>{percent}%</span>
                </div>
                <div
                  className="h-2 rounded-full bg-pitch-950"
                  role="progressbar"
                  aria-valuenow={action.progress.value}
                  aria-valuemin={0}
                  aria-valuemax={action.progress.max}
                  aria-label={action.progress.label}
                >
                  <div className="h-full rounded-full bg-gold" style={{ width: `${percent}%` }} />
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          <Link href={action.href} className="btn btn-primary px-5 py-2.5 text-sm">
            {action.label}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          {action.secondaryHref && action.secondaryLabel && (
            <Link href={action.secondaryHref} className="btn btn-ghost px-5 py-2.5 text-sm">
              {action.secondaryLabel}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
