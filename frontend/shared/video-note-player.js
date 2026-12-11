// Плеер видеосообщений-кружков, общий для десктопной и мобильной версий.
//
// Кружок не начинает загрузку, пока его не откроют: в чате может быть много
// видео, и тянуть их все сразу незачем. Играет со звуком, по клику ставится
// на паузу. Одновременно звучит только один медиаэлемент.

import { CONFIG } from "./config.js";
import { UI } from "./ui.js";
import { stopAllVoicePlayback } from "./voice-player.js";

let activeVideo = null;

function createPlayIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M8 5.5v13l11-6.5z");
    path.setAttribute("fill", "currentColor");
    svg.appendChild(path);
    return svg;
}

function createMuteIcon(muted) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const speaker = document.createElementNS("http://www.w3.org/2000/svg", "path");
    speaker.setAttribute(
        "d",
        "M4 9.5v5h3.2L12 18.5v-13L7.2 9.5H4z"
    );
    speaker.setAttribute("fill", "currentColor");
    svg.appendChild(speaker);
    if (muted) {
        const slash = document.createElementNS("http://www.w3.org/2000/svg", "path");
        slash.setAttribute("d", "M16 9l5 6M21 9l-5 6");
        slash.setAttribute("fill", "none");
        slash.setAttribute("stroke", "currentColor");
        slash.setAttribute("stroke-width", "2");
        slash.setAttribute("stroke-linecap", "round");
        svg.appendChild(slash);
    } else {
        const wave = document.createElementNS("http://www.w3.org/2000/svg", "path");
        wave.setAttribute("d", "M15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.5 7.5 0 0 1 0 10.4");
        wave.setAttribute("fill", "none");
        wave.setAttribute("stroke", "currentColor");
        wave.setAttribute("stroke-width", "2");
        wave.setAttribute("stroke-linecap", "round");
        svg.appendChild(wave);
    }
    return svg;
}

function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function stopAllVideoPlayback() {
    if (!activeVideo) return;
    try {
        activeVideo.pause();
    } catch (err) {
        // Видео уже остановлено
    }
    activeVideo = null;
}

// Останавливает видео, которое играет в удаляемом или заменяемом пузыре.
export function stopVideoIn(node) {
    node?.querySelector?.(".video-note-message")?.stopVideo?.();
}

export function createVideoNotePlayer(msg) {
    const wrap = UI.el("div", "video-note-message");
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "button");
    wrap.setAttribute("aria-label", "Воспроизвести видеосообщение");
    wrap.title = "Воспроизвести видеосообщение";

    const ring = UI.el("div", "video-note-player-ring");
    const video = UI.el("video", "video-note-video");
    video.src = CONFIG.API_BASE + msg.video_note_url;
    video.playsInline = true;
    video.loop = true;
    video.preload = "none";

    const overlay = UI.el("div", "video-note-play-overlay");
    overlay.appendChild(createPlayIcon());

    const mute = UI.el("button", "video-note-mute");
    mute.type = "button";
    mute.title = "Выключить звук";
    mute.setAttribute("aria-label", "Выключить звук");
    mute.appendChild(createMuteIcon(false));
    let muted = false;

    const time = UI.el(
        "span",
        "video-note-time",
        formatDuration(msg.video_note_duration)
    );

    ring.append(video, overlay);
    wrap.append(ring, mute, time);

    const setPlaying = (playing) => {
        wrap.classList.toggle("is-playing", playing);
        overlay.classList.toggle("is-visible", !playing);
    };

    const play = () => {
        stopAllVoicePlayback();
        stopAllVideoPlayback();
        activeVideo = video;
        video.play().catch(() => {
            UI.toast("Не удалось воспроизвести видеосообщение");
            if (activeVideo === video) activeVideo = null;
            setPlaying(false);
        });
    };

    const toggle = (event) => {
        event?.stopPropagation();
        if (video.paused) {
            play();
        } else {
            video.pause();
        }
    };

    wrap.addEventListener("click", toggle);
    wrap.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle(event);
    });

    mute.addEventListener("click", (event) => {
        event.stopPropagation();
        muted = !muted;
        video.muted = muted;
        mute.replaceChildren(createMuteIcon(muted));
        mute.title = muted ? "Включить звук" : "Выключить звук";
        mute.setAttribute(
            "aria-label",
            muted ? "Включить звук" : "Выключить звук"
        );
    });

    video.addEventListener("play", () => setPlaying(true));
    video.addEventListener("pause", () => setPlaying(false));
    video.addEventListener("playing", () => {
        overlay.classList.remove("is-loading");
        setPlaying(true);
    });
    video.addEventListener("waiting", () => {
        if (!video.paused) overlay.classList.add("is-loading");
    });
    video.addEventListener("timeupdate", () => {
        const total = Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : Number(msg.video_note_duration) || 0;
        const ratio = total > 0 ? Math.min(1, video.currentTime / total) : 0;
        ring.style.setProperty("--video-note-progress", `${ratio * 100}%`);
        time.textContent = formatDuration(
            video.currentTime > 0 ? video.currentTime : total
        );
    });
    video.addEventListener("ended", () => setPlaying(false));
    video.addEventListener("error", () => {
        setPlaying(false);
        UI.toast("Не удалось загрузить видеосообщение");
    });

    wrap.stopVideo = () => {
        video.pause();
        if (activeVideo === video) activeVideo = null;
    };

    setPlaying(false);
    return wrap;
}
