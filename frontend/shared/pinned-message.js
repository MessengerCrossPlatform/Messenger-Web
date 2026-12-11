// Полоса закреплённого сообщения над лентой чата.
//
// Одна на чат: сервер хранит не больше одного закрепления. Полоса показывает
// автора и превью, по клику переходит к сообщению. Крестик снимает закрепление,
// если у пользователя есть на это право (в канале — только у владельца).

import { API } from "./api.js";
import { UI } from "./ui.js";

function preview(message) {
    if (!message || message.is_deleted) return "Сообщение удалено";
    if (message.text) return message.text;
    if (message.video_note_url) return "📹 Видеосообщение";
    if (message.audio_url) return "🎤 Голосовое сообщение";
    const urls = Array.isArray(message.media_urls) ? message.media_urls : [];
    if (urls.length || message.media_url) return "📷 Изображение";
    return "Сообщение";
}

export const PinnedMessage = {
    message: null,
    chatId: null,
    canUnpin: false,
    onJump: null,
    bound: false,

    init({ onJump } = {}) {
        this.onJump = onJump || null;
        if (this.bound) return;
        if (!document.getElementById("pinned-bar")) return;
        this.bound = true;

        const bar = document.getElementById("pinned-bar");
        bar.addEventListener("click", (event) => {
            if (event.target.closest("#pinned-bar-unpin")) return;
            if (this.message) this.onJump?.(this.message.id);
        });
        bar.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            if (event.target.closest("#pinned-bar-unpin")) return;
            event.preventDefault();
            if (this.message) this.onJump?.(this.message.id);
        });
        document.getElementById("pinned-bar-unpin")?.addEventListener("click", (event) => {
            event.stopPropagation();
            this.unpin();
        });

        // Сокет и локальные действия из меню сообщения присылают одни и те же
        // события: полоса обновляется независимо от того, кто закрепил.
        document.addEventListener("messenger:message-pinned", (event) => {
            this.handleEvent(event.detail || {});
        });
        document.addEventListener("messenger:message-unpinned", (event) => {
            this.handleEvent(event.detail || {});
        });
        document.addEventListener("messenger:message-deleted", (event) => {
            this.handleEvent(event.detail || {});
        });
        document.addEventListener("messenger:message-edited", (event) => {
            this.handleEvent(event.detail || {});
        });
    },

    setCanUnpin(value) {
        this.canUnpin = Boolean(value);
        const unpin = document.getElementById("pinned-bar-unpin");
        if (unpin) unpin.classList.toggle("hidden", !this.canUnpin);
    },

    async load(chatId, { canUnpin = false } = {}) {
        this.chatId = chatId;
        this.canUnpin = Boolean(canUnpin);
        this.clear();
        try {
            const data = await API.getPinnedMessage(chatId);
            // Пока ждали ответ, пользователь мог открыть другой чат.
            if (this.chatId !== chatId) return;
            if (data && data.message) this.apply(data.message);
        } catch (err) {
            // Полоса не критична для переписки: просто не показываем её.
        }
    },

    apply(message) {
        if (!message || message.is_deleted) {
            this.clear();
            return;
        }
        const bar = document.getElementById("pinned-bar");
        const text = document.getElementById("pinned-bar-text");
        const unpin = document.getElementById("pinned-bar-unpin");
        if (!bar || !text) return;

        this.message = message;
        const author = message.sender_nickname ? `${message.sender_nickname}: ` : "";
        text.textContent = author + preview(message);
        if (unpin) unpin.classList.toggle("hidden", !this.canUnpin);
        bar.classList.remove("hidden");
    },

    clear() {
        this.message = null;
        const bar = document.getElementById("pinned-bar");
        if (bar) bar.classList.add("hidden");
        const text = document.getElementById("pinned-bar-text");
        if (text) text.textContent = "";
    },

    // Чат закрыт: события из него больше не должны показывать полосу.
    close() {
        this.chatId = null;
        this.clear();
    },

    async unpin() {
        if (!this.message) return;
        try {
            const updated = await API.unpinMessage(this.message.id);
            this.clear();
            document.dispatchEvent(new CustomEvent("messenger:message-unpinned", {
                detail: { ...updated, type: "message_unpinned" }
            }));
        } catch (err) {
            UI.toast(err.message);
        }
    },

    // Единая точка для событий сокета и локальных действий из меню сообщения.
    handleEvent(detail) {
        if (!detail) return;
        if (this.chatId === null || Number(detail.chat_id) !== this.chatId) return;

        if (detail.type === "message_pinned") {
            this.apply(detail);
            return;
        }
        if (detail.type === "message_unpinned" || detail.type === "message_deleted") {
            if (this.message && Number(detail.id) === this.message.id) this.clear();
            return;
        }
        if (detail.type === "message_edited" && this.message && Number(detail.id) === this.message.id) {
            this.apply(detail);
        }
    }
};
