-- =============================================================================
-- Course access — sell a single course (a recordings folder) to anyone
-- =============================================================================
-- Someone who buys one course (e.g. "1. Root Chakra Bootcamp") without
-- Lifinity gets access to just that folder. An admin grants it by email, so a
-- buyer is covered before their account exists.
--
--   course_access          who can watch which folder, until when (NULL =
--                          lifetime). One row per email + folder.
--   course_grant_covers()  true when the signed-in person has a live grant on
--                          a folder or any folder above it.
--   has_course_access()    true when they have any live grant.
--   video_summaries policy a granted folder's videos are readable even when
--                          the folder is a Karma Recode folder.
--
-- Idempotent — safe to re-run.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS course_access (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text        NOT NULL CHECK (email = lower(btrim(email))),
  folder_id   uuid        NOT NULL REFERENCES content_folders(id) ON DELETE CASCADE,
  -- NULL = lifetime access.
  expires_at  timestamptz,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email, folder_id)
);

CREATE INDEX IF NOT EXISTS course_access_email_idx ON course_access (email);

DROP TRIGGER IF EXISTS course_access_set_updated_at ON course_access;
CREATE TRIGGER course_access_set_updated_at
  BEFORE UPDATE ON course_access
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

ALTER TABLE course_access ENABLE ROW LEVEL SECURITY;

-- A person may read their own grants (to list "My Courses"); only the service
-- role writes.
DROP POLICY IF EXISTS "Own course access" ON course_access;
CREATE POLICY "Own course access" ON course_access
  FOR SELECT USING (email = lower(auth.jwt() ->> 'email'));

-- True when the signed-in person has a live grant on this folder or any
-- folder above it.
CREATE OR REPLACE FUNCTION course_grant_covers(fid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, 1 AS depth FROM content_folders WHERE id = fid
    UNION ALL
    SELECT f.id, f.parent_id, up.depth + 1
    FROM content_folders f
    JOIN up ON f.id = up.parent_id
    WHERE up.depth < 20
  )
  SELECT EXISTS (
    SELECT 1
    FROM course_access c
    JOIN up ON up.id = c.folder_id
    WHERE c.email = lower(auth.jwt() ->> 'email')
      AND (c.expires_at IS NULL OR c.expires_at > now())
  );
$$;

CREATE OR REPLACE FUNCTION has_course_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM course_access
    WHERE email = lower(auth.jwt() ->> 'email')
      AND (expires_at IS NULL OR expires_at > now())
  );
$$;

REVOKE ALL ON FUNCTION course_grant_covers(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION has_course_access()       FROM PUBLIC;
GRANT EXECUTE ON FUNCTION course_grant_covers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION has_course_access()       TO authenticated;

-- Videos: as before (Karma Recode folders only for Karma Recode members and
-- the team), plus anyone holding a live grant on the folder.
DROP POLICY IF EXISTS "Published summaries viewable" ON video_summaries;
CREATE POLICY "Published summaries viewable" ON video_summaries
  FOR SELECT USING (
    is_published = true
    AND auth.role() = 'authenticated'
    AND (
      folder_id IS NULL
      OR NOT folder_is_karma_recode(folder_id)
      OR can_view_karma_recode()
      OR course_grant_covers(folder_id)
    )
  );

COMMIT;
