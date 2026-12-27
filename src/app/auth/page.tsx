'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { onboardingPath } from '@/lib/clubs';
import { createClient } from '@/lib/supabase/browser';
import { SITE_URL } from '@/lib/site-url';

type Message = {
  type: 'success' | 'error';
  text: string;
};

function getRedirectTarget() {
  // Home surfaces the results recap (points banked, rank change, AI debrief)
  // right at the top the moment there's something settled to show — so sign-in
  // should land there, not skip past it straight to Matches.
  const fallback = '/';
  const params = new URLSearchParams(window.location.search);
  const next = params.get('next');

  // Only honor an explicit, same-origin `next` (e.g. the "Sign in to predict"
  // CTA returning you to a match). Otherwise land on Home — no referrer-based
  // guessing, which used to dump users on a random match page.
  if (next && next.startsWith('/') && !next.startsWith('//')) return next;

  return fallback;
}

// `useSearchParams` reads the auth-link `error` param during render, so the
// banner is seeded into state without a `typeof window` branch (the old source
// of the hydration mismatch). It must run under a Suspense boundary, which the
// default export below provides.
function getLinkError(error: string | null) {
  if (error === 'link_expired') return 'That link has expired. Please sign in again.';
  if (error === 'invalid_link') return 'That link was invalid. Please sign in again.';
  return null;
}

export default function AuthPage() {
  return (
    <Suspense fallback={null}>
      <AuthPageInner />
    </Suspense>
  );
}

function AuthPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const linkError = getLinkError(searchParams.get('error'));
  const [mode, setMode] = useState<'signup' | 'signin'>(searchParams.get('mode') === 'signup' ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(linkError);
  const [messageType, setMessageType] = useState<Message['type']>(linkError ? 'error' : 'success');

  function showMessage(nextMessage: Message) {
    setMessageType(nextMessage.type);
    setMessage(nextMessage.text);
  }

  async function signInWithPassword() {
    setLoading(true);
    setMessage(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });

      if (error) {
        showMessage({ type: 'error', text: error.message });
        return;
      }

      showMessage({ type: 'success', text: 'Signed in. Taking you in...' });
      router.replace(getRedirectTarget());
      router.refresh();
    } catch (error) {
      showMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not sign in.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function sendPasswordReset() {
    if (!email) {
      showMessage({ type: 'error', text: 'Enter your email above, then tap "Forgot password?".' });
      return;
    }

    setLoading(true);
    setMessage(null);

    try {
      const supabase = createClient();
      // Use the default Supabase recovery email ({{ .ConfirmationURL }}): it
      // routes through Supabase's /auth/v1/verify endpoint and redirects back
      // here with the session in the URL hash, which the update-password page
      // picks up via onAuthStateChange/getSession. No custom email template
      // (which would require SMTP) is needed.
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${SITE_URL}/auth/update-password`,
      });

      if (error) {
        showMessage({ type: 'error', text: error.message });
        return;
      }

      showMessage({
        type: 'success',
        text: 'Check your email for a link to reset your password.',
      });
    } catch (error) {
      showMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not send reset email.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function signUpWithPassword() {
    setLoading(true);
    setMessage(null);

    try {
      const supabase = createClient();
      const redirectTarget = getRedirectTarget();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName || undefined },
        },
      });

      if (error) {
        showMessage({ type: 'error', text: error.message });
        return;
      }

      if (data.session) {
        // Step 2 of sign-up: pick a club, then on to where they were headed.
        showMessage({ type: 'success', text: 'Account created. Taking you in...' });
        router.replace(onboardingPath(redirectTarget));
        router.refresh();
      } else {
        showMessage({ type: 'success', text: 'Account created. Please sign in.' });
      }
    } catch (error) {
      showMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not create account.',
      });
    } finally {
      setLoading(false);
    }
  }

  const signingUp = mode === 'signup';
  const inputClass =
    'w-full rounded-2xl border-2 border-pitch-600 bg-pitch-950 px-4 py-3 text-chalk placeholder:text-pitch-400 focus:border-gold focus:outline-none';

  return (
    <div className="-mx-4 -mt-8 min-h-screen bg-pitch-900 px-4 pb-8 pt-6 text-chalk sm:mx-auto sm:mt-0 sm:max-w-md sm:rounded-[2rem] sm:px-6">
      <div className="mx-auto max-w-md">
        <p className="text-sm font-semibold text-pitch-300">{signingUp ? 'Step 1 of 3' : 'Welcome back'}</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">
          {signingUp ? 'Join FanBrain' : 'Sign in'}
        </h1>
        <p className="mt-2 text-pitch-200">
          {signingUp ? 'Free to play. Pick your club next, then your first six.' : 'Your picks are waiting.'}
        </p>

        <div role="tablist" aria-label="Sign in or join" className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-pitch-800 p-1">
          {(['signup', 'signin'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setMessage(null);
              }}
              className={`min-h-11 rounded-xl text-sm font-bold ${mode === m ? 'bg-gold text-ink' : 'text-pitch-200 hover:text-chalk'}`}
            >
              {m === 'signup' ? 'New here' : 'I have an account'}
            </button>
          ))}
        </div>

        {message && (
          <p
            role={messageType === 'error' ? 'alert' : 'status'}
            className={`mt-4 rounded-2xl px-4 py-3 text-sm font-semibold ${
              messageType === 'error' ? 'bg-coral text-coral-ink' : 'bg-pitch-700 text-chalk'
            }`}
          >
            {message}
          </p>
        )}

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (signingUp) void signUpWithPassword();
            else void signInWithPassword();
          }}
        >
          {signingUp && (
            <label className="block space-y-1.5">
              <span className="text-sm font-bold text-pitch-200">Your name on the tables</span>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="What your mates call you"
                autoComplete="nickname"
                maxLength={40}
                className={inputClass}
              />
            </label>
          )}
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-pitch-200">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              className={inputClass}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-bold text-pitch-200">Password</span>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              autoComplete={signingUp ? 'new-password' : 'current-password'}
              className={inputClass}
            />
          </label>
          {!signingUp && (
            <button
              type="button"
              disabled={loading}
              onClick={sendPasswordReset}
              className="min-h-11 text-sm font-semibold text-gold underline-offset-2 hover:underline disabled:opacity-50"
            >
              Forgot password?
            </button>
          )}
          <button
            type="submit"
            disabled={loading}
            className="flex h-14 w-full items-center justify-center rounded-2xl bg-gold font-display text-2xl font-extrabold uppercase tracking-wide text-ink hover:bg-gold-light disabled:opacity-60"
          >
            {loading ? 'One moment' : signingUp ? 'Next: pick your club' : 'Sign in'}
          </button>
        </form>
        <PrivacyNote />
      </div>
    </div>
  );
}

function PrivacyNote() {
  return (
    <div className="mt-5 flex gap-3 rounded-2xl bg-pitch-800 p-4 text-sm text-pitch-200">
      <ShieldCheck size={18} className="mt-0.5 shrink-0 text-gold" aria-hidden="true" />
      <p>
        We only use your details to run FanBrain AI, save your picks and power the AI features.
        We won&apos;t sell your data or use it for anything unrelated.
      </p>
    </div>
  );
}
