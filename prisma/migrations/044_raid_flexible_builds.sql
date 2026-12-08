ALTER TABLE "ForeverCharacter" ADD COLUMN "buildOptions" JSONB,
  ADD CONSTRAINT "ForeverCharacter_build_options_object" CHECK ("buildOptions" IS NULL OR jsonb_typeof("buildOptions") = 'object');
ALTER TABLE "ForeverRaidSignup" ADD COLUMN "buildOptions" JSONB,
  ADD COLUMN "lootOverride" JSONB,
  ADD CONSTRAINT "ForeverRaidSignup_build_options_object" CHECK ("buildOptions" IS NULL OR jsonb_typeof("buildOptions") = 'object'),
  ADD CONSTRAINT "ForeverRaidSignup_loot_override_object" CHECK ("lootOverride" IS NULL OR jsonb_typeof("lootOverride") = 'object');
