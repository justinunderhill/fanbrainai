import { Skeleton } from '@/components/Skeleton';

/** Loading shape for any screen built on StandingsView: title, tabs, your-position card, rows. */
export function TableSkeleton({ label }: { label: string }) {
  return (
    <div className="mx-auto max-w-xl" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-2 h-12 w-40" />
      <Skeleton className="mt-4 h-[3.25rem]" />
      <Skeleton className="mt-3 h-20 rounded-3xl" />
      <div className="mt-4 flex flex-col gap-1.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-[3.25rem]" />
        ))}
      </div>
    </div>
  );
}
