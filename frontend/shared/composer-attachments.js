// Предпросмотр выбранных фотографий над полем ввода.
//
// Модуль общий для десктопной и мобильной версий: файлы копятся в памяти,
// пользователь может удалить, отредактировать или добавить ещё фото, а
// отправка уходит одним multipart-запросом и создаёт одно сообщение.

import { CONFIG } from "./config.js";
import { editImageFile } from "./photo-editor.js";
import { UI } from "./ui.js";

export const MAX_ATTACHMENTS = 5;

let items = [];
let seq = 0;
let busy = false;
let refs = null;
let isEditing = () => false;
let onEditImage = () => {};
let onChange = () => {};

function revoke(item) {
    if (!item || !item.url) return;
    try {
        URL.revokeObjectURL(item.url);
    } catch (err) {
        // URL уже мог быть отозван
    }
}

function notifyChange() {
    onChange(items.length);
}

function render() {
    if (!refs) return;
    const count = items.length;
    refs.root.classList.toggle("hidden", count === 0);
    refs.count.textContent = count
        ? `Фотографии: ${count} из ${MAX_ATTACHMENTS}`
        : "";
    refs.list.replaceChildren();

    for (const item of items) {
        const tile = UI.el("div", "attachment-tile");
        tile.dataset.id = item.id;

        const image = document.createElement("img");
        image.className = "attachment-thumb";
        image.src = item.url;
        image.alt = "Выбранное фото";
        image.draggable = false;
        tile.appendChild(image);

        const remove = UI.el("button", "attachment-remove", "×");
        remove.type = "button";
        remove.title = "Убрать фото";
        remove.setAttribute("aria-label", "Убрать фото");
        remove.disabled = busy;
        remove.addEventListener("click", (event) => {
            event.stopPropagation();
            if (busy) return;
            const index = items.findIndex((entry) => entry.id === item.id);
            if (index < 0) return;
            revoke(items[index]);
            items.splice(index, 1);
            render();
            notifyChange();
        });
        tile.appendChild(remove);

        const edit = UI.el("button", "attachment-edit", "✎");
        edit.type = "button";
        edit.title = "Редактировать фото";
        edit.setAttribute("aria-label", "Редактировать фото");
        edit.disabled = busy;
        edit.addEventListener("click", (event) => {
            event.stopPropagation();
            if (busy) return;
            editImageFile(item.file)
                .then((edited) => {
                    if (!edited) return;
                    const target = items.find((entry) => entry.id === item.id);
                    if (!target) return;
                    revoke(target);
                    target.file = edited;
                    target.url = URL.createObjectURL(edited);
                    render();
                })
                .catch((err) => UI.toast(err.message || "Не удалось изменить фото"));
        });
        tile.appendChild(edit);
        refs.list.appendChild(tile);
    }

    if (count < MAX_ATTACHMENTS) {
        const add = UI.el("button", "attachment-add", "+");
        add.type = "button";
        add.title = "Добавить фото";
        add.setAttribute("aria-label", "Добавить фото");
        add.disabled = busy;
        add.addEventListener("click", () => {
            if (busy) return;
            document.getElementById("image-input")?.click();
        });
        refs.list.appendChild(add);
    }

    refs.clear.disabled = busy || count === 0;
    refs.root.classList.toggle("is-busy", busy);
}

export const ComposerAttachments = {
    init(options = {}) {
        refs = {
            root: document.getElementById("composer-attachments"),
            list: document.getElementById("composer-attachments-list"),
            count: document.getElementById("composer-attachments-count"),
            clear: document.getElementById("composer-attachments-clear")
        };
        if (!refs.root || !refs.list || !refs.count || !refs.clear) {
            refs = null;
            return;
        }
        isEditing = options.isEditing || (() => false);
        onEditImage = options.onEditImage || (() => {});
        onChange = options.onChange || (() => {});

        refs.clear.addEventListener("click", () => {
            if (!busy) this.clear();
        });
        render();
    },

    addFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length || busy) return 0;

        if (isEditing()) {
            const image = files.find((file) => file.type.startsWith("image/"));
            if (!image) {
                UI.toast("Можно прикреплять только изображения");
                return 0;
            }
            onEditImage(image);
            return 0;
        }

        let added = 0;
        for (const file of files) {
            if (items.length >= MAX_ATTACHMENTS) {
                UI.toast(`Можно прикрепить не больше ${MAX_ATTACHMENTS} фото`);
                break;
            }
            if (!file.type.startsWith("image/")) {
                UI.toast("Можно прикреплять только изображения");
                continue;
            }
            if (file.size > CONFIG.MAX_IMAGE_BYTES) {
                UI.toast("Файл больше 5 МБ");
                continue;
            }
            items.push({
                id: ++seq,
                file,
                url: URL.createObjectURL(file)
            });
            added += 1;
        }

        if (added) {
            render();
            notifyChange();
        }
        return added;
    },

    files() {
        return items.map((item) => item.file);
    },

    count() {
        return items.length;
    },

    isFull() {
        return items.length >= MAX_ATTACHMENTS;
    },

    setBusy(value) {
        busy = Boolean(value);
        render();
    },

    clear() {
        for (const item of items) revoke(item);
        items = [];
        render();
        notifyChange();
    }
};
