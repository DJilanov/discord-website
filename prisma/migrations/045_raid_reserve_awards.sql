ALTER TABLE "ForeverRaidSignup" ADD COLUMN "reserveAwards" JSONB,
  ADD CONSTRAINT "ForeverRaidSignup_reserve_awards_object"
  CHECK ("reserveAwards" IS NULL OR jsonb_typeof("reserveAwards") = 'object');

ALTER TABLE "ForeverRaidEvent" DROP CONSTRAINT "ForeverRaidEvent_reserveLimits_check";
ALTER TABLE "ForeverRaidEvent" ADD CONSTRAINT "ForeverRaidEvent_reserveLimits_check" CHECK (
  "reserveLimits" IS NULL OR (
    "eventType" = 'raid' AND "catalogId" IS NOT NULL AND
    jsonb_typeof("reserveLimits") = 'object' AND
    "reserveLimits" ?& ARRAY['tank','healer','damage'] AND
    "reserveLimits" - ARRAY['tank','healer','damage','lead','autoConsumables'] = '{}'::jsonb AND
    (NOT ("reserveLimits" ? 'autoConsumables') OR jsonb_typeof("reserveLimits"->'autoConsumables') = 'boolean') AND
    jsonb_typeof("reserveLimits"->'tank') = 'number' AND
    jsonb_typeof("reserveLimits"->'healer') = 'number' AND
    jsonb_typeof("reserveLimits"->'damage') = 'number' AND
    ("reserveLimits"->>'tank')::numeric BETWEEN 0 AND 10 AND
    ("reserveLimits"->>'healer')::numeric BETWEEN 0 AND 10 AND
    ("reserveLimits"->>'damage')::numeric BETWEEN 0 AND 10 AND
    ("reserveLimits"->>'tank')::numeric = trunc(("reserveLimits"->>'tank')::numeric) AND
    ("reserveLimits"->>'healer')::numeric = trunc(("reserveLimits"->>'healer')::numeric) AND
    ("reserveLimits"->>'damage')::numeric = trunc(("reserveLimits"->>'damage')::numeric) AND
    (NOT ("reserveLimits" ? 'lead') OR (
      jsonb_typeof("reserveLimits"->'lead') = 'number' AND
      ("reserveLimits"->>'lead')::numeric BETWEEN 0 AND 10 AND
      ("reserveLimits"->>'lead')::numeric = trunc(("reserveLimits"->>'lead')::numeric)
    )) AND
    "reserveLimit" = greatest(("reserveLimits"->>'tank')::numeric,
      ("reserveLimits"->>'healer')::numeric, ("reserveLimits"->>'damage')::numeric,
      coalesce(("reserveLimits"->>'lead')::numeric, 0))
  )
);
