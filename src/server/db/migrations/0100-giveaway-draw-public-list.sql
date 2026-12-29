-- E8-05 (D-271): the anonymous entry list beside the draw proof. Each draw
-- gives every person in its snapshot one random pseudonym, and the snapshot
-- hash becomes the SHA-256 of the public list (entry ID and pseudonym).
--
-- Refuse first, changing nothing, while any draw exists in any state: its
-- recorded snapshot hash covers the old line form and would stop
-- reproducing.
LOCK TABLE giveaway_draw IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM giveaway_draw) THEN
    RAISE EXCEPTION 'E8-05 does not change the snapshot hash while giveaway_draw holds a draw';
  END IF;
END;
$$;

-- One random pseudonym per draw and person (16 bytes from node:crypto, as
-- lowercase hex), written before the person's entries are hashed and copied.
-- No foreign key to subscriber: like the snapshot rows, it survives erasure.
CREATE TABLE giveaway_draw_pseudonym (
  draw_id uuid NOT NULL REFERENCES giveaway_draw(id),
  subscriber_id uuid NOT NULL,
  pseudonym text NOT NULL CHECK (pseudonym ~ '^[0-9a-f]{32}$'),
  PRIMARY KEY (draw_id, subscriber_id),
  UNIQUE (draw_id, pseudonym)
);

CREATE FUNCTION reject_draw_pseudonym_after_commit()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM giveaway_draw
             WHERE id = NEW.draw_id AND snapshot_committed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a committed giveaway snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_draw_pseudonym_write_once
BEFORE INSERT ON giveaway_draw_pseudonym
FOR EACH ROW EXECUTE FUNCTION reject_draw_pseudonym_after_commit();

-- Insert-only for the application.
GRANT SELECT, INSERT ON TABLE giveaway_draw_pseudonym TO velskins_app;
