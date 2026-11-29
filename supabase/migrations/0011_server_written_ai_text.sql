-- AI verdicts and roasts are now written server-side by /api/ai/verdict and
-- /api/ai/roast, so the browser no longer needs write access to them (and
-- previously could store arbitrary text there).
--
-- Apply AFTER the deploy that moves those writes server-side: older clients
-- still write these columns from the browser.
revoke update (ai_verdict, ai_roast) on public.predictions from authenticated;
