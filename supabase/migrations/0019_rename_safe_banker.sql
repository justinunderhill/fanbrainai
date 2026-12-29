-- Rename the "The Safe Banker" fan type to "The Safe Pair of Hands".
-- "Banker" is betting slang, and FanBrain is not a betting product.
--
-- Apply AFTER the deploy that renames the type in src/lib/ai/prompts.ts: the
-- older code can still save the old name. Safe to run more than once.
--
-- Summaries that mention the old name are updated too. updated_at is left
-- alone because the profile itself has not been regenerated.
update public.fan_profiles
set
  personality_type = replace(personality_type, 'The Safe Banker', 'The Safe Pair of Hands'),
  summary = regexp_replace(summary, 'Safe Banker', 'Safe Pair of Hands', 'gi')
where personality_type = 'The Safe Banker'
   or summary ~* 'Safe Banker';
