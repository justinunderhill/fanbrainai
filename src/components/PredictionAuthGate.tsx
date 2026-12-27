'use client';

import type { MatchWithTeams, Prediction } from '@/lib/types';
import { PredictionForm } from '@/components/PredictionForm';
import { SignInToPredictPanel } from '@/components/SignInToPredictPanel';
import { useAuth } from '@/components/AuthProvider';

export function PredictionAuthGate({
  match,
  initialPrediction = null,
  nextMatch = null,
}: {
  match: MatchWithTeams;
  initialPrediction?: Prediction | null;
  nextMatch?: MatchWithTeams | null;
}) {
  const { loading, user } = useAuth();

  if (loading) {
    return (
      <section className="rounded-3xl bg-pitch-800 p-5 text-pitch-200">
        Checking sign-in...
      </section>
    );
  }

  if (!user) {
    return <SignInToPredictPanel returnTo={`/matches/${match.id}`} />;
  }

  return <PredictionForm match={match} initialPrediction={initialPrediction} nextMatch={nextMatch} />;
}
