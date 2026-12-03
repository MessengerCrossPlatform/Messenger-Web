// Service worker для Web Push. Кэширования нет: он нужен только для
// показа уведомлений и перехода в чат по клику.

self.addEventListener("install", () => {
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
    event.waitUntil((async () => {
        let payload = {};
        try {
            payload = event.data ? event.data.json() : {};
        } catch (err) {
            payload = { body: event.data ? event.data.text() : "" };
        }

        const title = payload.title || "Messenger";
        const body = payload.body || "Новое сообщение";
        const chatId = payload.chat_id;
        const hasChat = chatId !== undefined && chatId !== null;
        const target = hasChat
            ? `/index.html?chat=${encodeURIComponent(chatId)}`
            : "/index.html";

        // Если вкладка открыта и активна, пользователь и так видит сообщение.
        const windows = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true
        });
        if (windows.some((client) => client.visibilityState === "visible" && client.focused)) {
            return;
        }

        await self.registration.showNotification(title, {
            body,
            data: { url: target, chat_id: chatId },
            tag: hasChat ? `chat-${chatId}` : "messenger",
            renotify: true
        });
    })());
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const data = event.notification.data || {};
    const url = data.url || "/index.html";

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true
        });

        for (const client of windows) {
            if ("navigate" in client) {
                await client.focus();
                try {
                    const navigated = await client.navigate(url);
                    if (navigated) return;
                } catch (err) {
                    // Не удалось переиспользовать окно — откроем новое.
                }
            }
        }

        await self.clients.openWindow(url);
    })());
});
