import { ShareButton } from '@/components/ShareButton';

/** Invite card for a league. Anyone who opens the shared link can join. */
export function InviteLink({ inviteCode, leagueName }: { inviteCode: string; leagueName: string }) {
  return (
    <section className="flex items-center gap-4 rounded-3xl bg-pitch-800 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">Invite your mates</h2>
        <p className="text-sm text-pitch-300">Anyone with the link can join.</p>
      </div>
      <ShareButton
        path={`/leagues/join/${inviteCode}`}
        title={`Join my FanBrain league: ${leagueName}`}
        label="Invite"
        className="btn btn-primary shrink-0 px-5 py-2.5"
        shareText={`Join my football prediction league "${leagueName}" on FanBrain:`}
      />
    </section>
  );
}
