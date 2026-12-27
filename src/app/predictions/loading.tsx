import { Skeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6" role="status" aria-busy="true">
      <span className="sr-only">Loading your picks…</span>
      <div>
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-2 h-12 w-44" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Skeleton className="mb-1 h-7 w-32" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
    </div>
  );
}
