import { Skeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4" role="status" aria-busy="true">
      <span className="sr-only">Loading your profile…</span>
      <div>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-2 h-12 w-40" />
      </div>
      <Skeleton className="h-64 rounded-3xl" />
      <Skeleton className="h-72 rounded-3xl" />
      <Skeleton className="h-16 rounded-3xl" />
    </div>
  );
}
