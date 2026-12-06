// Редактор фото перед отправкой: поворот, отражение, кадрирование и зум.
// Работает без библиотек: рисуем на canvas, сохраняем JPEG через toBlob.

const PREVIEW_SIDE = 720;
const EXPORT_SIDE = 2048;

const RATIOS = [
    { id: "original", label: "Исходный", value: null },
    { id: "square", label: "1:1", value: 1 },
    { id: "portrait", label: "4:5", value: 4 / 5 },
    { id: "wide", label: "16:9", value: 16 / 9 }
];

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(url);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("Не удалось открыть изображение"));
        };
        image.src = url;
    });
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function stageAspect(image, ratio, angle) {
    if (ratio) return ratio;
    const rotated = Math.abs(angle) % 180 === 90;
    const width = rotated ? image.naturalHeight : image.naturalWidth;
    const height = rotated ? image.naturalWidth : image.naturalHeight;
    return width / height;
}

function canvasSize(image, ratio, angle) {
    const aspect = stageAspect(image, ratio, angle);
    if (aspect >= 1) {
        return {
            width: PREVIEW_SIDE,
            height: Math.max(1, Math.round(PREVIEW_SIDE / aspect))
        };
    }
    return {
        width: Math.max(1, Math.round(PREVIEW_SIDE * aspect)),
        height: PREVIEW_SIDE
    };
}

function paint(ctx, image, width, height, state, factor = 1) {
    const rotated = Math.abs(state.angle) % 180 === 90;
    const imageWidth = image.naturalWidth;
    const imageHeight = image.naturalHeight;
    const effectiveWidth = rotated ? imageHeight : imageWidth;
    const effectiveHeight = rotated ? imageWidth : imageHeight;
    // В режиме «Исходный» показываем фото целиком, в остальных — заполняем
    // выбранную рамку, как в настоящем кропе.
    const cover = state.ratio !== null;
    const base = cover
        ? Math.max(width / effectiveWidth, height / effectiveHeight)
        : Math.min(width / effectiveWidth, height / effectiveHeight);
    const scale = base * state.zoom;

    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(
        width / 2 + state.panX * factor,
        height / 2 + state.panY * factor
    );
    ctx.rotate((state.angle * Math.PI) / 180);
    ctx.scale(state.flipped ? -1 : 1, 1);
    ctx.drawImage(
        image,
        (-scale * imageWidth) / 2,
        (-scale * imageHeight) / 2,
        scale * imageWidth,
        scale * imageHeight
    );
    ctx.restore();
}

function makeButton(className, text, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.title = label;
    button.setAttribute("aria-label", label);
    return button;
}

function buildEditor(file, image) {
    return new Promise((resolve) => {
        const state = {
            ratio: null,
            angle: 0,
            flipped: false,
            zoom: 1,
            panX: 0,
            panY: 0
        };

        const overlay = document.createElement("div");
        overlay.className = "photo-editor";
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-label", "Редактирование изображения");

        const dialog = document.createElement("div");
        dialog.className = "photo-editor-dialog";

        const header = document.createElement("div");
        header.className = "photo-editor-header";
        const title = document.createElement("h2");
        title.className = "photo-editor-title";
        title.textContent = "Редактирование фото";
        const close = makeButton("photo-editor-close", "×", "Отменить изменения");
        header.append(title, close);

        const stage = document.createElement("div");
        stage.className = "photo-editor-stage";
        const canvas = document.createElement("canvas");
        canvas.className = "photo-editor-canvas";
        canvas.setAttribute("aria-label", "Область кадрирования");
        stage.appendChild(canvas);
        const ctx = canvas.getContext("2d");

        const ratios = document.createElement("div");
        ratios.className = "photo-editor-ratios";
        ratios.setAttribute("role", "group");
        ratios.setAttribute("aria-label", "Пропорции кадра");
        const ratioButtons = new Map();
        for (const item of RATIOS) {
            const button = makeButton(
                "photo-editor-ratio" + (item.id === "original" ? " active" : ""),
                item.label,
                item.label
            );
            button.addEventListener("click", () => {
                state.ratio = item.value;
                state.zoom = 1;
                state.panX = 0;
                state.panY = 0;
                for (const [id, node] of ratioButtons) {
                    node.classList.toggle("active", id === item.id);
                }
                resize();
            });
            ratioButtons.set(item.id, button);
            ratios.appendChild(button);
        }

        const tools = document.createElement("div");
        tools.className = "photo-editor-tools";
        const rotateLeft = makeButton(
            "photo-editor-tool",
            "⟲",
            "Повернуть влево"
        );
        const rotateRight = makeButton(
            "photo-editor-tool",
            "⟳",
            "Повернуть вправо"
        );
        const flip = makeButton("photo-editor-tool", "⇋", "Отразить по горизонтали");
        const reset = makeButton("photo-editor-tool", "↺", "Сбросить изменения");
        tools.append(rotateLeft, rotateRight, flip, reset);

        const zoomRow = document.createElement("label");
        zoomRow.className = "photo-editor-zoom-row";
        const zoomText = document.createElement("span");
        zoomText.textContent = "Масштаб";
        const zoom = document.createElement("input");
        zoom.type = "range";
        zoom.min = "1";
        zoom.max = "3";
        zoom.step = "0.01";
        zoom.value = "1";
        zoom.className = "photo-editor-zoom";
        zoomRow.append(zoomText, zoom);

        const footer = document.createElement("div");
        footer.className = "photo-editor-actions";
        const cancel = makeButton("photo-editor-cancel", "Отмена", "Отменить");
        const save = makeButton("photo-editor-save", "Готово", "Сохранить фото");
        footer.append(cancel, save);

        dialog.append(header, stage, ratios, tools, zoomRow, footer);
        overlay.appendChild(dialog);
        (document.getElementById("app-root") || document.body).appendChild(overlay);
        document.body.classList.add("photo-editor-open");

        function currentScale(width, height) {
            const rotated = Math.abs(state.angle) % 180 === 90;
            const effectiveWidth = rotated ? image.naturalHeight : image.naturalWidth;
            const effectiveHeight = rotated ? image.naturalWidth : image.naturalHeight;
            const cover = state.ratio !== null;
            const base = cover
                ? Math.max(width / effectiveWidth, height / effectiveHeight)
                : Math.min(width / effectiveWidth, height / effectiveHeight);
            return {
                scale: base * state.zoom,
                width: effectiveWidth,
                height: effectiveHeight
            };
        }

        function clampPan() {
            const info = currentScale(canvas.width, canvas.height);
            const maxX = Math.max(
                0,
                (info.width * info.scale - canvas.width) / 2
            );
            const maxY = Math.max(
                0,
                (info.height * info.scale - canvas.height) / 2
            );
            state.panX = clamp(state.panX, -maxX, maxX);
            state.panY = clamp(state.panY, -maxY, maxY);
        }

        function draw() {
            if (!ctx) return;
            clampPan();
            paint(ctx, image, canvas.width, canvas.height, state);
        }

        function resize() {
            const size = canvasSize(image, state.ratio, state.angle);
            canvas.width = size.width;
            canvas.height = size.height;
            draw();
        }

        function cleanup() {
            document.removeEventListener("keydown", onKeyDown);
            document.body.classList.remove("photo-editor-open");
            overlay.remove();
        }

        function finish(result) {
            cleanup();
            resolve(result);
        }

        function onKeyDown(event) {
            if (event.key === "Escape") {
                event.preventDefault();
                finish(null);
            }
        }

        rotateLeft.addEventListener("click", () => {
            state.angle = (state.angle + 270) % 360;
            state.panX = 0;
            state.panY = 0;
            resize();
        });
        rotateRight.addEventListener("click", () => {
            state.angle = (state.angle + 90) % 360;
            state.panX = 0;
            state.panY = 0;
            resize();
        });
        flip.addEventListener("click", () => {
            state.flipped = !state.flipped;
            draw();
        });
        reset.addEventListener("click", () => {
            state.angle = 0;
            state.flipped = false;
            state.zoom = 1;
            state.panX = 0;
            state.panY = 0;
            zoom.value = "1";
            resize();
        });
        zoom.addEventListener("input", () => {
            state.zoom = Number(zoom.value) || 1;
            draw();
        });
        close.addEventListener("click", () => finish(null));
        cancel.addEventListener("click", () => finish(null));
        save.addEventListener("click", () => {
            save.disabled = true;
            save.textContent = "Сохраняем…";
            try {
                const factor = EXPORT_SIDE / Math.max(canvas.width, canvas.height);
                const output = document.createElement("canvas");
                output.width = Math.max(1, Math.round(canvas.width * factor));
                output.height = Math.max(1, Math.round(canvas.height * factor));
                const outputContext = output.getContext("2d");
                paint(
                    outputContext,
                    image,
                    output.width,
                    output.height,
                    state,
                    factor
                );
                output.toBlob((blob) => {
                    if (!blob) {
                        save.disabled = false;
                        save.textContent = "Готово";
                        return;
                    }
                    const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
                    finish(
                        new File([blob], `${baseName}-edited.jpg`, {
                            type: "image/jpeg",
                            lastModified: Date.now()
                        })
                    );
                }, "image/jpeg", 0.92);
            } catch (err) {
                save.disabled = false;
                save.textContent = "Готово";
            }
        });

        canvas.addEventListener("pointerdown", (event) => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            canvas.setPointerCapture(event.pointerId);
            const rect = canvas.getBoundingClientRect();
            canvas.__drag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                panX: state.panX,
                panY: state.panY,
                factor: canvas.width / rect.width
            };
        });
        canvas.addEventListener("pointermove", (event) => {
            const drag = canvas.__drag;
            if (!drag || drag.pointerId !== event.pointerId) return;
            state.panX = drag.panX + (event.clientX - drag.startX) * drag.factor;
            state.panY = drag.panY + (event.clientY - drag.startY) * drag.factor;
            draw();
        });
        const endDrag = (event) => {
            const drag = canvas.__drag;
            if (!drag || drag.pointerId !== event.pointerId) return;
            canvas.__drag = null;
            try {
                canvas.releasePointerCapture(event.pointerId);
            } catch (err) {
                // указатель мог быть уже отпущен
            }
        };
        canvas.addEventListener("pointerup", endDrag);
        canvas.addEventListener("pointercancel", endDrag);

        document.addEventListener("keydown", onKeyDown);
        resize();
        save.focus({ preventScroll: true });
    });
}

// Возвращает File с отредактированным JPEG или null, если пользователь отменил.
export function editImageFile(file) {
    return loadImage(file).then((image) => buildEditor(file, image));
}
