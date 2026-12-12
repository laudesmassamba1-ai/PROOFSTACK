-- The seven-step protocol's own answers.
--
-- `goal` and `level` are still the engine's inputs; `risk` and `role` are the questions
-- people actually answer, and the API derives the pair. Keeping both is deliberate: the
-- derivation is auditable and an older client can still send the engine fields directly.
ALTER TABLE workspace_onboarding ADD COLUMN team_scale TEXT;
ALTER TABLE workspace_onboarding ADD COLUMN role TEXT;
ALTER TABLE workspace_onboarding ADD COLUMN risk TEXT;
ALTER TABLE workspace_onboarding ADD COLUMN deadline TEXT;
