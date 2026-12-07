ALTER TABLE "ForeverRaidEvent" ADD COLUMN "slotRequirements" JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof("slotRequirements") = 'array' AND jsonb_array_length("slotRequirements") <= 100);

CREATE FUNCTION forever_raid_reserved_seat_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE requirement JSONB;
BEGIN
  IF NEW.status <> 'accepted' OR NEW."partyIndex" IS NULL OR NEW."slotIndex" IS NULL THEN RETURN NEW; END IF;
  SELECT r INTO requirement FROM "ForeverRaidEvent" e,
    jsonb_array_elements(e."slotRequirements") r WHERE e.id=NEW."eventId"
    AND (r->>'partyIndex')::integer=NEW."partyIndex" AND (r->>'slotIndex')::integer=NEW."slotIndex";
  IF requirement IS NOT NULL AND
    (requirement->>'className' IS DISTINCT FROM NEW.character->>'className'
    OR (requirement->>'role' IS NOT NULL AND requirement->>'role' IS DISTINCT FROM NEW.role)) THEN
    RAISE EXCEPTION 'This roster slot is reserved for another class or role.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ForeverRaidSignup_reserved_seat" BEFORE INSERT OR UPDATE OF status, character, role, "partyIndex", "slotIndex"
  ON "ForeverRaidSignup" FOR EACH ROW EXECUTE FUNCTION forever_raid_reserved_seat_guard();

CREATE FUNCTION forever_raid_slot_requirements_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE requirement JSONB;
BEGIN
  FOR requirement IN SELECT * FROM jsonb_array_elements(NEW."slotRequirements") LOOP
    IF (requirement->>'partyIndex')::integer*5+(requirement->>'slotIndex')::integer >= NEW.capacity THEN
      RAISE EXCEPTION 'Reserved slot exceeds raid capacity.' USING ERRCODE='23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ForeverRaidSignup" s WHERE s."eventId"=NEW.id AND s.status='accepted'
      AND s."partyIndex"=(requirement->>'partyIndex')::integer AND s."slotIndex"=(requirement->>'slotIndex')::integer
      AND (s.character->>'className' IS DISTINCT FROM requirement->>'className'
        OR (requirement->>'role' IS NOT NULL AND s.role IS DISTINCT FROM requirement->>'role'))) THEN
      RAISE EXCEPTION 'A selected player does not match this reserved slot.' USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ForeverRaidEvent_slot_requirements" BEFORE UPDATE OF "slotRequirements", capacity
  ON "ForeverRaidEvent" FOR EACH ROW EXECUTE FUNCTION forever_raid_slot_requirements_guard();
