import { Skeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5" role="status" aria-busy="true">
      <span className="sr-only">Loading matches</span>
      <div>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-2 h-12 w-56" />
      </div>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-24 rounded-3xl" />
      <Skeleton className="h-12 w-full sm:max-w-xs" />
      <div className="flex flex-col gap-1.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-[4.5rem]" />
        ))}
      </div>
    </div>
  );
}
