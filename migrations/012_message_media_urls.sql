-- Несколько фотографий в одном сообщении.
-- media_url остаётся первой картинкой: на него опираются старые клиенты,
-- превью чатов, push-уведомления и пересланные копии.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_urls TEXT DEFAULT NULL;
