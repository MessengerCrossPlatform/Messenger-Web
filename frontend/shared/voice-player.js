// Плеер голосовых сообщений, общий для десктопной и мобильной версий.
//
// Собственный плеер вместо <audio controls> нужен, чтобы вид совпадал с
// остальными пузырями и чтобы одновременно играла только одна запись.

import { CONFIG } from "./config.js";
import { UI } from "./ui.js";
import { stopAllVideoPlayback } from "./video-note-player.js";

let activeAudio = null;

export function formatVoiceDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function createIcon(paused) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (paused) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M8 5.5v13l11-6.5z");
        path.setAttribute("fill", "currentColor");
        svg.appendChild(path);
    } else {
        const left = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        left.setAttribute("x", "6.5");
        left.setAttribute("y", "5.5");
        left.setAttribute("width", "3.6");
        left.setAttribute("height", "13");
        left.setAttribute("rx", "1.2");
        const right = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        right.setAttribute("x", "13.9");
        right.setAttribute("y", "5.5");
        right.setAttribute("width", "3.6");
        right.setAttribute("height", "13");
        right.setAttribute("rx", "1.2");
        left.setAttribute("fill", "currentColor");
        right.setAttribute("fill", "currentColor");
        svg.append(left, right);
    }
    return svg;
}

function pauseActive(except) {
    if (activeAudio && activeAudio !== except) {
        activeAudio.pause();
    }
}

// Останавливает запись, которая играет в удаляемом или заменяемом пузыре.
export function stopVoiceIn(node) {
    const wrap = node?.querySelector?.(".voice-message");
    wrap?.stopVoice?.();
}

// Закрытие чата или перезагрузка ленты: ни одна запись не должна продолжать
// играть без видимого пузыря.
export function stopAllVoicePlayback() {
    if (!activeAudio) return;
    activeAudio.pause();
    activeAudio = null;
}

export function createVoicePlayer(msg) {
    const wrap = UI.el("div", "voice-message");
    const play = UI.el("button", "voice-play");
    play.type = "button";
    play.setAttribute("aria-label", "Воспроизвести голосовое сообщение");
    play.title = "Воспроизвести";
    play.appendChild(createIcon(true));

    const track = UI.el("button", "voice-track");
    track.type = "button";
    track.setAttribute("aria-label", "Перемотать запись");
    const progress = UI.el("span", "voice-progress");
    track.appendChild(progress);

    const time = UI.el(
        "span",
        "voice-time",
        formatVoiceDuration(msg.audio_duration)
    );

    const audio = new Audio(CONFIG.API_BASE + msg.audio_url);
    // Не тянем все записи чата сразу: длительность известна из сообщения.
    audio.preload = "none";

    let duration = Number(msg.audio_duration) || 0;

    const setPlaying = (playing) => {
        play.replaceChildren(createIcon(!playing));
        play.title = playing ? "Пауза" : "Воспроизвести";
        play.setAttribute(
            "aria-label",
            playing ? "Приостановить голосовое сообщение" : "Воспроизвести голосовое сообщение"
        );
        wrap.classList.toggle("is-playing", playing);
    };

    const renderProgress = () => {
        const total = Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : duration;
        const current = audio.currentTime || 0;
        const ratio = total > 0 ? Math.min(1, current / total) : 0;
        progress.style.width = `${ratio * 100}%`;
        time.textContent = formatVoiceDuration(
            current > 0 && !audio.paused ? current : duration || total
        );
    };

    play.addEventListener("click", (event) => {
        event.stopPropagation();
        if (audio.paused) {
            pauseActive(audio);
            stopAllVideoPlayback();
            activeAudio = audio;
            audio.play().catch(() => {
                UI.toast("Не удалось воспроизвести запись");
                activeAudio = null;
                setPlaying(false);
            });
        } else {
            audio.pause();
        }
    });

    track.addEventListener("click", (event) => {
        event.stopPropagation();
        const total = Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : duration;
        if (!total) return;
        const rect = track.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        audio.currentTime = ratio * total;
        renderProgress();
    });

    audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
            duration = audio.duration;
        }
        renderProgress();
    });
    audio.addEventListener("play", () => setPlaying(true));
    audio.addEventListener("pause", () => {
        setPlaying(false);
        renderProgress();
    });
    audio.addEventListener("ended", () => {
        setPlaying(false);
        progress.style.width = "0%";
        time.textContent = formatVoiceDuration(duration);
        if (activeAudio === audio) activeAudio = null;
    });
    audio.addEventListener("timeupdate", renderProgress);
    audio.addEventListener("error", () => {
        setPlaying(false);
        UI.toast("Не удалось загрузить голосовое сообщение");
    });

    wrap.append(play, track, time);
    // Плеер не должен открывать контекстное меню выделения сообщения
    wrap.addEventListener("click", (event) => event.stopPropagation());
    wrap.stopVoice = () => {
        audio.pause();
        if (activeAudio === audio) activeAudio = null;
    };
    renderProgress();
    return wrap;
}
