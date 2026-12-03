// Web Push в браузере: разрешение, подписка и синхронизация с сервером.
//
// Push API требует HTTPS (или localhost) и service worker. На iPhone
// уведомления работают только у сайта, добавленного на экран «Домой».

import { API } from "./api.js";
import { CONFIG } from "./config.js";

const SW_URL = "/sw.js";

function urlBase64ToUint8Array(value) {
    const padding = "=".repeat((4 - (value.length % 4)) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function isIosNonStandalone() {
    const ua = navigator.userAgent || "";
    const ios = /iPad|iPhone|iPod/.test(ua)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios && !window.navigator.standalone;
}

export const WebPush = {
    supported() {
        return Boolean(
            window.isSecureContext
            && "Notification" in window
            && "serviceWorker" in navigator
            && "PushManager" in window
        );
    },

    async status() {
        let subscribed = false;
        if (this.supported()) {
            try {
                const registration = await navigator.serviceWorker.getRegistration(SW_URL);
                if (registration) {
                    subscribed = Boolean(await registration.pushManager.getSubscription());
                }
            } catch (err) {
                subscribed = false;
            }
        }

        return {
            supported: this.supported(),
            permission: "Notification" in window ? Notification.permission : "denied",
            subscribed,
            enabled: localStorage.getItem(CONFIG.STORAGE.WEB_PUSH_ENABLED) === "1",
            iosNeedsInstall: isIosNonStandalone()
        };
    },

    async enable() {
        if (!this.supported()) {
            throw new Error(this.unsupportedMessage());
        }

        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
            throw new Error("Браузер не разрешил уведомления. Разрешите их в настройках сайта.");
        }

        const registration = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
        await navigator.serviceWorker.ready;

        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            subscription = await this.subscribe(registration);
        }

        await API.registerWebPush(subscription.toJSON());
        localStorage.setItem(CONFIG.STORAGE.WEB_PUSH_ENABLED, "1");
        localStorage.setItem(CONFIG.STORAGE.WEB_PUSH_ENDPOINT, subscription.endpoint);
        return subscription;
    },

    async subscribe(registration) {
        const { public_key: publicKey } = await API.getWebPushKey();
        if (!publicKey) {
            throw new Error("Сервер не настроил Web Push");
        }
        return registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
    },

    async disable() {
        const registration = await navigator.serviceWorker.getRegistration(SW_URL);
        const subscription = registration
            ? await registration.pushManager.getSubscription()
            : null;

        if (subscription) {
            try {
                await API.unregisterWebPush(subscription.endpoint);
            } catch (err) {
                // Сервер мог быть недоступен. Браузер всё равно отписываем:
                // иначе уведомления продолжат приходить.
            }
            await subscription.unsubscribe();
        }

        localStorage.removeItem(CONFIG.STORAGE.WEB_PUSH_ENABLED);
        localStorage.removeItem(CONFIG.STORAGE.WEB_PUSH_ENDPOINT);
    },

    // Вызывается при загрузке приложения: возвращает подписку на сервер,
    // если разрешение уже выдано, и восстанавливает её после истечения.
    async sync() {
        if (!this.supported() || Notification.permission !== "granted") return;
        if (localStorage.getItem(CONFIG.STORAGE.WEB_PUSH_ENABLED) !== "1") return;

        try {
            const registration = await navigator.serviceWorker.getRegistration(SW_URL);
            if (!registration) return;

            let subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                subscription = await this.subscribe(registration);
            }

            await API.registerWebPush(subscription.toJSON());
            localStorage.setItem(CONFIG.STORAGE.WEB_PUSH_ENDPOINT, subscription.endpoint);
        } catch (err) {
            // Фоновая синхронизация: при ошибке сети попробуем в следующий раз.
        }
    },

    unsupportedMessage() {
        if (!window.isSecureContext) {
            return "Push-уведомления работают только по HTTPS или на localhost.";
        }
        if (isIosNonStandalone()) {
            return "На iPhone добавьте сайт на экран «Домой» и откройте его оттуда.";
        }
        return "Этот браузер не поддерживает push-уведомления.";
    }
};
