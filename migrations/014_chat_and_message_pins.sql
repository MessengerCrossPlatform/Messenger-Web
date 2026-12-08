-- Закрепление чатов и сообщений.
--
-- Закрепление чата — личная настройка участника, поэтому столбцы живут в
-- chat_members: у одного и того же чата у разных людей разный порядок.
-- Скрытие чата (удаление из списка) тоже личное: строки messages и chats
-- не трогаются, новое сообщение снова показывает чат.
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMP DEFAULT NULL;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMP DEFAULT NULL;

-- Закреплённое сообщение: одновременно в чате закреплено не больше одного.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMP DEFAULT NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- Поиск закреплённого сообщения при открытии чата.
CREATE INDEX IF NOT EXISTS idx_messages_pinned
    ON messages(chat_id) WHERE is_pinned = TRUE;
-- Закреплённые и скрытые чаты в списке пользователя.
CREATE INDEX IF NOT EXISTS idx_chat_members_hidden
    ON chat_members(user_id) WHERE is_hidden = TRUE;
