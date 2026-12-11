// Запись голосовых сообщений по удержанию кнопки.
//
// Модуль общий для десктопной и мобильной версий: держим микрофон, пока
// палец или кнопка мыши нажаты, отпускание отправляет запись. Короткий клик
// по кнопке (без удержания) открывает запись видеосообщения-кружка.
// Максимум голосового — 5 минут, дальше запись останавливается и уходит сама.

import { UI } from "./ui.js";
import { VideoNoteRecorder } from "./video-note-recorder.js";

export const MAX_VOICE_SECONDS = 5 * 60;
const HOLD_DELAY_MS = 260;

let options = null;
let button = null;
let bar = null;
let timerNode = null;
let labelNode = null;

let recorder = null;
let stream = null;
let chunks = [];
let startedAt = 0;
let ticker = null;
let pressing = false;
let starting = false;
let recording = false;
let uploading = false;
let cancelled = false;
let tooShort = false;
let pendingDuration = 0;
let holdTimer = null;
let tapCandidate = false;

function supported() {
    return Boolean(
        navigator.mediaDevices?.getUserMedia
        && typeof window.MediaRecorder !== "undefined"
    );
}

function pickMimeType() {
    // MP4/AAC первым: его понимают и браузеры, и мобильные плееры на iOS.
    // WebM/Opus остаётся запасным для Firefox, где MP4-записи нет.
    const types = [
        "audio/mp4;codecs=mp4a.40.2",
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus"
    ];
    if (typeof MediaRecorder.isTypeSupported !== "function") return "";
    return types.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function formatDuration(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function canRecord() {
    return !recording
        && !starting
        && !uploading
        && (!options?.canRecord || options.canRecord());
}

function showBar() {
    if (!bar) return;
    bar.classList.remove("hidden");
    labelNode.textContent = "Идёт запись · отпустите, чтобы отправить";
    timerNode.textContent = "0:00";
}

function hideBar() {
    if (!bar) return;
    bar.classList.add("hidden");
    if (ticker) {
        clearInterval(ticker);
        ticker = null;
    }
    button?.classList.remove("is-recording");
    button?.setAttribute("aria-pressed", "false");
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
}

function tick() {
    if (!recording) return;
    const elapsed = (Date.now() - startedAt) / 1000;
    if (timerNode) timerNode.textContent = formatDuration(elapsed);
    if (elapsed >= MAX_VOICE_SECONDS) {
        UI.toast("Максимальная длина голосового — 5 минут");
        stopRecording(true);
    }
}

function stopRecording(send) {
    if (!recorder || recorder.state === "inactive") return;
    const elapsed = (Date.now() - startedAt) / 1000;
    tooShort = elapsed < 0.7;
    cancelled = !send || tooShort;
    pendingDuration = Math.min(MAX_VOICE_SECONDS, Math.max(1, Math.round(elapsed)));
    recorder.stop();
}

async function finish() {
    const duration = pendingDuration;
    const blob = new Blob(chunks, {
        type: recorder?.mimeType || chunks[0]?.type || "audio/webm"
    });
    chunks = [];
    recorder = null;
    recording = false;
    hideBar();
    stopStream();

    if (cancelled) {
        if (tooShort) UI.toast("Удерживайте кнопку, чтобы записать голосовое");
        cancelled = false;
        tooShort = false;
        return;
    }
    if (!blob.size || duration < 1) {
        UI.toast("Удерживайте кнопку, чтобы записать голосовое");
        return;
    }

    uploading = true;
    try {
        await options?.onRecord?.(blob, duration);
    } catch (err) {
        UI.toast(err?.message || "Не удалось отправить голосовое сообщение");
    } finally {
        uploading = false;
    }
}

async function begin() {
    starting = true;
    cancelled = false;
    tooShort = false;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });
    } catch (err) {
        starting = false;
        UI.toast(
            err?.name === "NotAllowedError"
                ? "Разрешите доступ к микрофону"
                : "Не удалось включить микрофон"
        );
        return;
    }

    // Пользователь отпустил кнопку, пока браузер спрашивал разрешение.
    if (!pressing) {
        starting = false;
        stopStream();
        UI.toast("Микрофон готов. Удерживайте кнопку для записи");
        return;
    }

    const mimeType = pickMimeType();
    try {
        recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
    } catch (err) {
        starting = false;
        stopStream();
        UI.toast("Браузер не поддерживает запись звука");
        return;
    }

    chunks = [];
    recorder.addEventListener("dataavailable", (event) => {
        if (event.data && event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
        starting = false;
        finish();
    });
    recorder.start(250);

    starting = false;
    recording = true;
    startedAt = Date.now();
    showBar();
    ticker = setInterval(tick, 200);
    button?.classList.add("is-recording");
    button?.setAttribute("aria-pressed", "true");
}

function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    if (!canRecord()) {
        if (recording || starting) return;
        UI.toast("Сейчас отправить голосовое нельзя");
        return;
    }
    pressing = true;
    tapCandidate = true;
    try {
        button.setPointerCapture(event.pointerId);
    } catch (err) {
        // Захват не критичен: pointerup слушаем и на window
    }
    // Не начинаем запись сразу: сначала ждём, удержит ли пользователь
    // кнопку. Короткий клик — это уже видеосообщение.
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
        holdTimer = null;
        if (!pressing) return;
        tapCandidate = false;
        begin();
    }, HOLD_DELAY_MS);
}

function onPointerUp(event) {
    if (!pressing) return;
    pressing = false;
    const wasTap = tapCandidate && holdTimer !== null;
    if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
    }
    tapCandidate = false;

    if (wasTap) {
        openVideoNote();
        return;
    }
    if (recording) {
        stopRecording(true);
    } else if (starting) {
        // begin() сам поймёт, что кнопку уже отпустили
    }
    try {
        if (event?.pointerId !== undefined) {
            button.releasePointerCapture(event.pointerId);
        }
    } catch (err) {
        // Указатель уже отпущен
    }
}

function onPointerCancel() {
    if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
    }
    tapCandidate = false;
    if (!pressing) return;
    pressing = false;
    if (recording) stopRecording(false);
}

function openVideoNote() {
    if (!options?.onVideoRecord) {
        UI.toast("Запись видеосообщений недоступна");
        return;
    }
    VideoNoteRecorder.open({
        canRecord: options.canRecord,
        onRecord: options.onVideoRecord
    });
}

function onKeyDown(event) {
    if (event.key !== "Escape" || !recording) return;
    stopRecording(false);
    UI.toast("Запись отменена");
}

export const VoiceRecorder = {
    init(config = {}) {
        options = config;
        button = document.getElementById("voice-btn");
        bar = document.getElementById("voice-recording");
        timerNode = document.getElementById("voice-recording-time");
        labelNode = document.getElementById("voice-recording-label");
        if (!button) return;

        if (!supported()) {
            button.classList.add("hidden");
            return;
        }

        button.title = "Удерживайте для голосового, нажмите для видеосообщения";
        button.setAttribute(
            "aria-label",
            "Записать голосовое сообщение или открыть запись видео"
        );

        button.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerCancel);
        window.addEventListener("keydown", onKeyDown);
        button.addEventListener("contextmenu", (event) => event.preventDefault());
    },

    isRecording() {
        return recording;
    }
};
