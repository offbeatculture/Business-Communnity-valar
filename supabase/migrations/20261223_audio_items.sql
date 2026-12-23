-- =============================================================================
-- Audio items — a recording can be an audio file instead of a YouTube video
-- =============================================================================
-- audio_path is a path in the private `resources` storage bucket
-- (e.g. kr-audio/bootcamp-3/day-01.mp3). The file is streamed through
-- /api/content/[id]/audio, which only answers people who can read the row, so
-- the usual rules apply unchanged: Karma Recode folders for Karma Recode
-- members, course folders for buyers, the team for everything.
--
-- Audio rows keep youtube_url = '' and youtube_video_id = NULL.
--
-- Idempotent — safe to re-run.
-- =============================================================================

ALTER TABLE video_summaries
  ADD COLUMN IF NOT EXISTS audio_path text;

COMMENT ON COLUMN video_summaries.audio_path IS
  'Audio item: path of the file in the private resources bucket. NULL for YouTube videos.';
