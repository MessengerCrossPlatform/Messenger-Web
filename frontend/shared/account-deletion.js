// Общий сценарий удаления аккаунта для десктопа и мобильной версии.
//
// В профиле есть одна кнопка. Она открывает диалог подтверждения, после
// согласия вызывает API, очищает сессию и уводит на экран регистрации.

import { API } from "./api.js";
import { PATHS } from "./config.js";
import { Session } from "./session.js";
import { UI } from "./ui.js";

export const AccountDeletion = {
    init({ buttonId }) {
        const button = document.getElementById(buttonId);
        if (button) button.onclick = () => this.submit(button);
    },

    async submit(button) {
        if (!window.confirm(
            "Точно удалить аккаунт? Восстановить его будет нельзя."
        )) {
            return;
        }

        const label = button.textContent;
        button.disabled = true;
        button.textContent = "Удаляем…";

        try {
            await API.deleteAccount();
            // Аккаунт удалён, старый токен больше не действует.
            Session.logout(PATHS.REGISTER);
        } catch (err) {
            UI.toast(err.message);
            button.disabled = false;
            button.textContent = label;
        }
    }
};
