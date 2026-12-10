-- Голосовые сообщения.
-- audio_url — относительный путь /uploads/audio/<uuid>.<ext>, audio_duration —
-- длительность в секундах (не больше 300). Текст у таких сообщений пустой,
-- поэтому превью чата и пуш строятся по audio_url.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_url TEXT DEFAULT NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_duration INTEGER DEFAULT NULL;
