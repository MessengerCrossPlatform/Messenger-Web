-- Видеосообщения-кружки.
-- video_note_url — относительный путь /uploads/video_notes/<uuid>.<ext>,
-- video_note_duration — длительность в секундах (не больше 60). Текст у
-- таких сообщений пустой, поэтому превью чата и пуш строятся по video_note_url.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS video_note_url TEXT DEFAULT NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS video_note_duration INTEGER DEFAULT NULL;
