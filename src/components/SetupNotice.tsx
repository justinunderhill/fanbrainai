export function SetupNotice() {
  return (
    <div className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-5 text-chalk">
      <h2 className="font-display text-2xl font-extrabold uppercase leading-none">Supabase is not configured yet</h2>
      <p className="mt-2 text-sm text-pitch-200">
        Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to `.env.local`,
        then restart the dev server.
      </p>
    </div>
  );
}
