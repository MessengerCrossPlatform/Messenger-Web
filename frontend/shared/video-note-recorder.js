// Запись видеосообщений-кружков.
//
// Один клик по кнопке микрофона в композере открывает этот экран: живой
// предпросмотр камеры в круге, переключение фронтальной/основной камеры и
// запись со звуком. Второй клик по большой кнопке останавливает запись и
// отправляет кружок. Максимум — минута, как в Telegram.

import { UI } from "./ui.js";

export const MAX_VIDEO_NOTE_SECONDS = 60;

let overlay = null;
let preview = null;
let ring = null;
let timerNode = null;
let hintNode = null;
let recordBtn = null;
let switchBtn = null;
let config = null;
let stream = null;
let recorder = null;
let chunks = [];
let recording = false;
let starting = false;
let startedAt = 0;
let ticker = null;
let devices = [];
let facingMode = "user";
let activeDeviceId = null;
let pendingSend = false;
let pendingDuration = 0;
let wakeLock = null;

function supported() {
    return Boolean(
        navigator.mediaDevices?.getUserMedia
        && typeof window.MediaRecorder !== "undefined"
    );
}

function formatDuration(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function createSvg(path, className = "") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (className) svg.setAttribute("class", className);
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.setAttribute("d", path);
    node.setAttribute("fill", "none");
    node.setAttribute("stroke", "currentColor");
    node.setAttribute("stroke-width", "2");
    node.setAttribute("stroke-linecap", "round");
    node.setAttribute("stroke-linejoin", "round");
    svg.appendChild(node);
    return svg;
}

function stopStream() {
    if (!stream) return;
    for (const track of stream.getTracks()) {
        try {
            track.stop();
        } catch (err) {
            // Дорожка могла уже остановиться
        }
    }
    stream = null;
    if (preview) preview.srcObject = null;
}

function clearTicker() {
    if (!ticker) return;
    clearInterval(ticker);
    ticker = null;
}

function setProgress(seconds) {
    if (!ring) return;
    const ratio = Math.min(1, Math.max(0, seconds / MAX_VIDEO_NOTE_SECONDS));
    ring.style.setProperty("--video-note-progress", `${ratio * 100}%`);
    if (timerNode) timerNode.textContent = formatDuration(seconds);
}

function updateControls() {
    if (!recordBtn) return;
    recordBtn.classList.toggle("is-recording", recording);
    recordBtn.disabled = starting || (!stream && !recording);
    recordBtn.setAttribute(
        "aria-label",
        recording ? "Остановить и отправить видеосообщение" : "Записать видеосообщение"
    );
    switchBtn.disabled = recording || starting;
    if (hintNode) {
        hintNode.textContent = recording
            ? "Нажмите, чтобы остановить и отправить · до 1:00"
            : starting
            ? "Включаем камеру…"
            : "Нажмите на кнопку, чтобы записать";
    }
}

function tick() {
    if (!recording) return;
    const elapsed = (Date.now() - startedAt) / 1000;
    setProgress(elapsed);
    if (elapsed >= MAX_VIDEO_NOTE_SECONDS) {
        UI.toast("Максимальная длина видеосообщения — 1 минута");
        stopRecording(true);
    }
}

function pickMimeType() {
    // MP4/AAC понимают Safari и мобильные плееры, WebM/VP8 — Chrome и Firefox.
    const types = [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm"
    ];
    if (typeof MediaRecorder.isTypeSupported !== "function") return "";
    return types.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function finishRecording() {
    const duration = pendingDuration;
    const send = pendingSend;
    const blob = new Blob(chunks, {
        type: recorder?.mimeType || chunks[0]?.type || "video/webm"
    });
    chunks = [];
    recorder = null;
    recording = false;
    pendingSend = false;
    clearTicker();

    if (!send || duration < 1 || !blob.size) {
        if (send) UI.toast("Нажмите, чтобы записать видеосообщение");
        setProgress(0);
        updateControls();
        return;
    }

    // Закрываем камеру до загрузки: экран не должен держать её включённой.
    const onRecord = config?.onRecord;
    const closeOverlay = close;
    stopStream();
    closeOverlay();
    try {
        Promise.resolve(onRecord?.(blob, duration)).catch((err) => {
            UI.toast(err?.message || "Не удалось отправить видеосообщение");
        });
    } catch (err) {
        UI.toast(err?.message || "Не удалось отправить видеосообщение");
    }
}

function stopRecording(send) {
    if (!recorder || recorder.state === "inactive") return;
    const elapsed = (Date.now() - startedAt) / 1000;
    pendingSend = Boolean(send);
    pendingDuration = Math.min(
        MAX_VIDEO_NOTE_SECONDS,
        Math.max(1, Math.round(elapsed))
    );
    try {
        recorder.stop();
    } catch (err) {
        finishRecording();
    }
}

function startRecording() {
    if (recording || starting || !stream) return;
    const mimeType = pickMimeType();
    try {
        recorder = mimeType
            ? new MediaRecorder(stream, {
                mimeType,
                videoBitsPerSecond: 1500000,
                audioBitsPerSecond: 96000
            })
            : new MediaRecorder(stream);
    } catch (err) {
        try {
            recorder = mimeType
                ? new MediaRecorder(stream, { mimeType })
                : new MediaRecorder(stream);
        } catch (_inner) {
            UI.toast("Браузер не поддерживает запись видео");
            return;
        }
    }

    chunks = [];
    recorder.addEventListener("dataavailable", (event) => {
        if (event.data && event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("stop", finishRecording);
    try {
        recorder.start(250);
    } catch (err) {
        recorder = null;
        UI.toast("Не удалось начать запись видео");
        return;
    }

    recording = true;
    startedAt = Date.now();
    setProgress(0);
    updateControls();
    ticker = setInterval(tick, 200);
}

async function startPreview() {
    starting = true;
    updateControls();
    stopStream();

    const videoConstraints = activeDeviceId
        ? { deviceId: { exact: activeDeviceId } }
        : {
            facingMode: { ideal: facingMode },
            width: { ideal: 720 },
            height: { ideal: 720 }
        };
    const audioConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
    };

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: audioConstraints
        });
    } catch (err) {
        // Камеру могли отключить или выбрать другую — пробуем facingMode.
        if (activeDeviceId) {
            activeDeviceId = null;
            stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: facingMode },
                    width: { ideal: 720 },
                    height: { ideal: 720 }
                },
                audio: audioConstraints
            });
        } else {
            throw err;
        }
    }

    if (!overlay) {
        stopStream();
        return;
    }

    preview.srcObject = stream;
    try {
        await preview.play();
    } catch (err) {
        // Автовоспроизведение без звука разрешено, ошибка не критична
    }

    try {
        const list = await navigator.mediaDevices.enumerateDevices();
        devices = list.filter((device) => device.kind === "videoinput");
        const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
        activeDeviceId = settings.deviceId || activeDeviceId;

        // Фронтальную камеру показываем как зеркало, как в Telegram.
        let isFront = facingMode === "user";
        if (settings.facingMode) {
            isFront = settings.facingMode === "user";
        } else if (activeDeviceId) {
            const label = (devices.find(
                (device) => device.deviceId === settings.deviceId
            )?.label || "").toLowerCase();
            if (/(back|rear|основ|задн)/.test(label)) isFront = false;
            else if (/(front|перед|фронт)/.test(label)) isFront = true;
        }
        preview.classList.toggle("is-mirrored", isFront);
    } catch (err) {
        devices = [];
    }

    starting = false;
    updateControls();
}

async function switchCamera() {
    if (recording || starting) return;
    const videoTrack = stream?.getVideoTracks?.()[0];
    const settings = videoTrack?.getSettings?.() || {};
    const currentIndex = devices.findIndex(
        (device) => device.deviceId === settings.deviceId
    );

    if (devices.length > 1) {
        const next = devices[(currentIndex + 1) % devices.length];
        activeDeviceId = next.deviceId;
    } else {
        activeDeviceId = null;
        facingMode = facingMode === "user" ? "environment" : "user";
    }

    try {
        await startPreview();
        UI.toast(
            activeDeviceId
                ? "Камера переключена"
                : (facingMode === "user" ? "Фронтальная камера" : "Основная камера")
        );
    } catch (err) {
        UI.toast("Не удалось переключить камеру");
    }
}

function onRecordClick() {
    if (recording) {
        stopRecording(true);
    } else {
        startRecording();
    }
}

function onKeyDown(event) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
}

function requestWakeLock() {
    try {
        navigator.wakeLock?.request("screen").then((lock) => {
            wakeLock = lock;
        }).catch(() => {});
    } catch (err) {
        // Wake Lock не критичен
    }
}

function releaseWakeLock() {
    try {
        wakeLock?.release?.();
    } catch (err) {
        // Блокировка уже снята
    }
    wakeLock = null;
}

function close() {
    if (!overlay) return;
    const node = overlay;
    overlay = null;
    config = null;
    clearTicker();
    if (recorder && recorder.state !== "inactive") {
        pendingSend = false;
        try {
            recorder.stop();
        } catch (err) {
            // Запись уже остановлена
        }
    }
    recorder = null;
    recording = false;
    starting = false;
    chunks = [];
    stopStream();
    releaseWakeLock();
    document.removeEventListener("keydown", onKeyDown);
    document.body.classList.remove("video-note-open");
    node.remove();
}

function buildOverlay() {
    const node = UI.el("div", "video-note-overlay");
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-modal", "true");
    node.setAttribute("aria-label", "Запись видеосообщения");

    const top = UI.el("div", "video-note-top");
    const closeBtn = UI.el("button", "video-note-close", "×");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Закрыть запись видео");
    closeBtn.addEventListener("click", close);

    const title = UI.el("div", "video-note-title", "Видеосообщение");
    const timer = UI.el("div", "video-note-timer", "0:00");
    top.append(closeBtn, title, timer);

    const stage = UI.el("div", "video-note-stage");
    ring = UI.el("div", "video-note-ring");
    preview = UI.el("video", "video-note-preview");
    preview.autoplay = true;
    preview.muted = true;
    preview.playsInline = true;
    ring.appendChild(preview);
    stage.appendChild(ring);

    hintNode = UI.el("div", "video-note-hint", "Включаем камеру…");
    stage.appendChild(hintNode);

    const controls = UI.el("div", "video-note-controls");
    switchBtn = UI.el("button", "video-note-switch");
    switchBtn.type = "button";
    switchBtn.title = "Переключить камеру";
    switchBtn.setAttribute("aria-label", "Переключить камеру");
    switchBtn.appendChild(
        createSvg(
            "M4 7h11a4 4 0 0 1 4 4v1M20 17H9a4 4 0 0 1-4-4v-1M7 4 4 7l3 3M17 20l3-3-3-3"
        )
    );
    switchBtn.addEventListener("click", switchCamera);

    recordBtn = UI.el("button", "video-note-record");
    recordBtn.type = "button";
    recordBtn.setAttribute("aria-label", "Записать видеосообщение");
    recordBtn.addEventListener("click", onRecordClick);

    const spacer = UI.el("div", "video-note-spacer");
    controls.append(switchBtn, recordBtn, spacer);

    node.append(top, stage, controls);
    overlay = node;
    timerNode = timer;
}

export const VideoNoteRecorder = {
    async open(options = {}) {
        if (overlay) return;
        if (!supported()) {
            UI.toast("Браузер не поддерживает запись видео");
            return;
        }
        if (options.canRecord && !options.canRecord()) {
            UI.toast("Сейчас отправить видеосообщение нельзя");
            return;
        }

        config = options;
        facingMode = "user";
        activeDeviceId = null;
        devices = [];
        recording = false;
        starting = false;
        chunks = [];
        buildOverlay();
        document.body.appendChild(overlay);
        document.body.classList.add("video-note-open");
        document.addEventListener("keydown", onKeyDown);
        updateControls();
        requestWakeLock();

        try {
            await startPreview();
        } catch (err) {
            const message = err?.name === "NotAllowedError"
                ? "Разрешите доступ к камере и микрофону"
                : err?.name === "NotFoundError"
                ? "Камера не найдена"
                : "Не удалось включить камеру";
            close();
            UI.toast(message);
        }
    },

    isOpen() {
        return Boolean(overlay);
    }
};
