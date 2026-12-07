ALTER TABLE "ForeverRaidEvent"
  ADD COLUMN "reserveGroups" JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE FUNCTION forever_raid_reserve_groups_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  reserve_group jsonb;
  signup_id text;
  group_ids text[] := '{}';
  signup_ids text[] := '{}';
BEGIN
  IF jsonb_typeof(NEW."reserveGroups") <> 'array' OR jsonb_array_length(NEW."reserveGroups") > 20 THEN
    RAISE EXCEPTION 'Invalid reserve groups';
  END IF;
  FOR reserve_group IN SELECT value FROM jsonb_array_elements(NEW."reserveGroups") LOOP
    IF jsonb_typeof(reserve_group) <> 'object'
      OR jsonb_typeof(reserve_group->'id') IS DISTINCT FROM 'string'
      OR (reserve_group->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      OR (reserve_group->>'id') = ANY(group_ids)
      OR jsonb_typeof(reserve_group->'signupIds') IS DISTINCT FROM 'array'
      OR jsonb_array_length(reserve_group->'signupIds') > 5 THEN
      RAISE EXCEPTION 'Invalid reserve group or capacity';
    END IF;
    group_ids := array_append(group_ids, reserve_group->>'id');
    FOR signup_id IN SELECT value FROM jsonb_array_elements_text(reserve_group->'signupIds') LOOP
      IF signup_id = ANY(signup_ids) OR NOT EXISTS (
        SELECT 1 FROM "ForeverRaidSignup" WHERE id = signup_id AND "eventId" = NEW.id AND status = 'bench'
      ) THEN
        RAISE EXCEPTION 'Reserve groups must contain distinct benched players from this raid';
      END IF;
      signup_ids := array_append(signup_ids, signup_id);
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER "ForeverRaidEvent_reserve_groups" BEFORE INSERT OR UPDATE OF "reserveGroups"
  ON "ForeverRaidEvent" FOR EACH ROW EXECUTE FUNCTION forever_raid_reserve_groups_guard();

CREATE FUNCTION forever_raid_reserve_group_cleanup() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = 'bench' AND NEW."eventId" = OLD."eventId" THEN RETURN NEW; END IF;
  UPDATE "ForeverRaidEvent" e SET "reserveGroups" = (
    SELECT COALESCE(jsonb_agg(jsonb_set(g.value, '{signupIds}', (
      SELECT COALESCE(jsonb_agg(p.value ORDER BY p.ordinality), '[]'::jsonb)
      FROM jsonb_array_elements(g.value->'signupIds') WITH ORDINALITY p(value, ordinality)
      WHERE p.value <> to_jsonb(OLD.id)
    )) ORDER BY g.ordinality), '[]'::jsonb)
    FROM jsonb_array_elements(e."reserveGroups") WITH ORDINALITY g(value, ordinality)
  ) WHERE e.id = OLD."eventId" AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(e."reserveGroups") g WHERE g->'signupIds' ? OLD.id
  );
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "ForeverRaidSignup_reserve_group_cleanup" AFTER UPDATE OF status, "eventId" OR DELETE
  ON "ForeverRaidSignup" FOR EACH ROW EXECUTE FUNCTION forever_raid_reserve_group_cleanup();
