import { ShareButton } from '@/components/ShareButton';
import { fanTypePhrase } from '@/lib/utils';

export function ShareProfileButton({ token, personalityType }: { token: string; personalityType: string }) {
  return (
    <div className="mt-4">
      <ShareButton
        path={`/p/${token}`}
        title="My FanBrain fan type"
        label="Share my fan type"
        className="btn btn-primary w-full px-4 py-3"
        shareText={`I'm ${fanTypePhrase(personalityType)} on FanBrain. Find your football fan type:`}
      />
    </div>
  );
}
