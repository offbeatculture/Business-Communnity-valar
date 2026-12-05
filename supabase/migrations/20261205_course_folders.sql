-- =============================================================================
-- Course folders — courses sold one by one, kept apart from Lifinity
-- =============================================================================
-- A folder marked is_course (and everything inside it) is a paid course:
--
--   * it never shows in Recordings or the Karma Recode tab;
--   * its videos are readable only by people with a live course_access grant
--     on it (see 20261204_course_access.sql) and by the team;
--   * Lifinity and Karma Recode membership alone does NOT open it.
--
-- Admins manage these folders under Admin → Courses.
--
-- Run AFTER 20261204_course_access.sql. Idempotent — safe to re-run.
-- =============================================================================

BEGIN;

ALTER TABLE content_folders
  ADD COLUMN IF NOT EXISTS is_course boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN content_folders.is_course IS
  'Paid single course: this folder and everything below it are visible only to '
  'course_access grant holders and the team.';

-- True when this folder, or any folder above it, is a course.
CREATE OR REPLACE FUNCTION folder_is_course(fid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, is_course, 1 AS depth FROM content_folders WHERE id = fid
    UNION ALL
    SELECT f.id, f.parent_id, f.is_course, up.depth + 1
    FROM content_folders f
    JOIN up ON f.id = up.parent_id
    WHERE up.depth < 20
  )
  SELECT COALESCE(bool_or(is_course), false) FROM up;
$$;

-- The team (admin / recording admin / staff).
CREATE OR REPLACE FUNCTION is_content_team()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = (SELECT auth.uid())
      AND role IN ('admin', 'recording_admin', 'staff')
  );
$$;

REVOKE ALL ON FUNCTION folder_is_course(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_content_team()      FROM PUBLIC;
GRANT EXECUTE ON FUNCTION folder_is_course(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION is_content_team()      TO authenticated;

-- Videos:
--   * a course grant on the folder opens it (course or not, as before);
--   * the team sees everything;
--   * otherwise course folders are closed, and Karma Recode folders stay
--     Karma Recode only, as before.
DROP POLICY IF EXISTS "Published summaries viewable" ON video_summaries;
CREATE POLICY "Published summaries viewable" ON video_summaries
  FOR SELECT USING (
    is_published = true
    AND auth.role() = 'authenticated'
    AND (
      folder_id IS NULL
      OR course_grant_covers(folder_id)
      OR is_content_team()
      OR (
        NOT folder_is_course(folder_id)
        AND (NOT folder_is_karma_recode(folder_id) OR can_view_karma_recode())
      )
    )
  );

COMMIT;
