"""Push-уведомления через Firebase Cloud Messaging HTTP v1.

Мобильное приложение присылает FCM-токен на /api/push/devices, а сервер
отправляет уведомление получателям нового сообщения. Без настроенного
Firebase-проекта модуль тихо ничего не делает: чаты и WebSocket работают
как обычно.

Конфигурация (переменные окружения):

    FIREBASE_SERVICE_ACCOUNT_JSON
        JSON сервисного аккаунта целиком или путь к JSON-файлу.
    GOOGLE_APPLICATION_CREDENTIALS
        Альтернативный путь к тому же JSON (стандартная переменная Google).
    FIREBASE_PROJECT_ID
        Необязателен: по умолчанию берётся из сервисного аккаунта.

HTTP v1 требует OAuth2-токен. Его подписывает сам сервисный аккаунт
(RS256, PyJWT + cryptography), поэтому дополнительные SDK не нужны.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import jwt

import models
from database import SessionLocal

logger = logging.getLogger("messenger.push")

_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
_TOKEN_URL = "https://oauth2.googleapis.com/token"
_FCM_URL = "https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"

_lock = threading.Lock()
_account_loaded = False
_account: dict | None = None
_access_token: str | None = None
_access_expires_at = 0.0


def _load_account() -> dict | None:
    """Читает сервисный аккаунт один раз за жизнь процесса."""
    global _account_loaded, _account
    if _account_loaded:
        return _account
    with _lock:
        if _account_loaded:
            return _account
        _account_loaded = True

        raw = (
            os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
            or os.getenv("FIREBASE_SERVICE_ACCOUNT")
            or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        )
        if not raw:
            return None

        try:
            text = raw.strip()
            if text.startswith("{"):
                data = json.loads(text)
            else:
                with open(text, encoding="utf-8") as handle:
                    data = json.load(handle)
        except (OSError, ValueError) as error:
            logger.warning("Не удалось прочитать сервисный аккаунт Firebase: %s", error)
            return None

        if not data.get("client_email") or not data.get("private_key"):
            logger.warning("В сервисном аккаунте Firebase нет client_email/private_key")
            return None

        _account = data
        return _account


def configured() -> bool:
    return _load_account() is not None


def _access_token_for(account: dict) -> str | None:
    """OAuth2 access token с кэшем до истечения."""
    global _access_token, _access_expires_at
    now = time.time()
    if _access_token and now < _access_expires_at - 60:
        return _access_token

    with _lock:
        now = time.time()
        if _access_token and now < _access_expires_at - 60:
            return _access_token

        issued_at = int(now)
        try:
            assertion = jwt.encode(
                {
                    "iss": account["client_email"],
                    "scope": _SCOPE,
                    "aud": _TOKEN_URL,
                    "iat": issued_at,
                    "exp": issued_at + 3600,
                },
                account["private_key"],
                algorithm="RS256",
            )
            body = urllib.parse.urlencode(
                {
                    "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                    "assertion": assertion,
                }
            ).encode()
            request = urllib.request.Request(
                _TOKEN_URL,
                data=body,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            with urllib.request.urlopen(request, timeout=10) as response:
                payload = json.load(response)
        except Exception as error:  # сеть, подпись, формат ответа
            logger.warning("Не удалось получить токен Firebase: %s", error)
            return None

        token = payload.get("access_token")
        if not token:
            logger.warning("Firebase вернул ответ без access_token")
            return None

        _access_token = token
        _access_expires_at = now + int(payload.get("expires_in", 3600))
        return token


def _send_to_token(project_id: str, access_token: str, token: str, title: str, body: str, data: dict) -> str:
    """Отправляет одно уведомление.

    Возвращает "ok", "invalid" (токен больше не действителен) или "error"
    (временная ошибка — токен надо сохранить).
    """
    message = {
        "token": token,
        "notification": {"title": title, "body": body},
        "data": {key: str(value) for key, value in data.items()},
        "android": {
            "priority": "high",
            "notification": {
                "channel_id": "messages",
                "sound": "default",
                "default_vibrate_timings": True,
            },
        },
        "apns": {
            "payload": {
                "aps": {
                    "sound": "default",
                    "badge": 1,
                    "mutable-content": 1,
                }
            }
        },
    }
    request = urllib.request.Request(
        _FCM_URL.format(project_id=project_id),
        data=json.dumps({"message": message}).encode(),
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=utf-8",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            response.read()
            return "ok"
    except urllib.error.HTTPError as error:
        try:
            detail = error.read().decode("utf-8", "replace")
        except Exception:
            detail = ""
        if error.code == 404 or "UNREGISTERED" in detail or "INVALID_ARGUMENT" in detail:
            return "invalid"
        logger.warning("FCM ответил %s: %s", error.code, detail[:300])
        return "error"
    except Exception as error:
        logger.warning("FCM недоступен: %s", error)
        return "error"


def revoke_all_for_user(user_id: int) -> None:
    """Удаляет все push-токены пользователя (выход/удаление аккаунта)."""
    db = SessionLocal()
    try:
        db.query(models.DeviceToken).filter(models.DeviceToken.user_id == user_id).delete(synchronize_session=False)
        db.commit()
    except Exception as error:
        db.rollback()
        logger.warning("Не удалось отозвать push-токены пользователя %s: %s", user_id, error)
    finally:
        db.close()


def notify_new_message(
    recipient_ids: list[int],
    chat_id: int,
    sender_nickname: str | None,
    text: str | None,
    media_url: str | None,
    message_id: int,
) -> None:
    """Отправляет push получателям сообщения (вызывается в фоне)."""
    if not recipient_ids:
        return

    account = _load_account()
    if account is None:
        return

    project_id = os.getenv("FIREBASE_PROJECT_ID") or account.get("project_id")
    if not project_id:
        logger.warning("Не задан FIREBASE_PROJECT_ID, push пропущен")
        return

    access_token = _access_token_for(account)
    if not access_token:
        return

    db = SessionLocal()
    try:
        rows = db.query(models.DeviceToken).filter(models.DeviceToken.user_id.in_(recipient_ids)).all()
        tokens = [(row.id, row.token) for row in rows]
    finally:
        db.close()

    if not tokens:
        return

    title = (sender_nickname or "Messenger").strip() or "Messenger"
    body = (text or "").strip()
    if media_url:
        body = f"📷 {body}".strip()
    if not body:
        body = "Новое сообщение"
    if len(body) > 140:
        body = body[:137].rstrip() + "…"

    payload = {"chat_id": chat_id, "message_id": message_id, "title": title, "body": body}

    invalid_ids: list[int] = []
    for row_id, token in tokens:
        status = _send_to_token(project_id, access_token, token, title, body, payload)
        if status == "invalid":
            invalid_ids.append(row_id)

    if invalid_ids:
        cleanup = SessionLocal()
        try:
            cleanup.query(models.DeviceToken).filter(models.DeviceToken.id.in_(invalid_ids)).delete(
                synchronize_session=False
            )
            cleanup.commit()
        except Exception as error:
            cleanup.rollback()
            logger.warning("Не удалось удалить недействительные push-токены: %s", error)
        finally:
            cleanup.close()
