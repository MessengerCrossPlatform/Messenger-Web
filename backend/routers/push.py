"""Регистрация устройств для push-уведомлений."""

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import models
import schemas
from auth import get_current_user
from database import get_db

router = APIRouter(prefix="/api/push", tags=["push"])

PLATFORMS = {"android", "ios"}


@router.post("/devices", status_code=204)
def register_device(
    payload: schemas.PushDeviceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Привязывает FCM-токен к текущему пользователю.

    Токен уникален: при смене аккаунта на том же устройстве он переходит
    новому владельцу, чтобы уведомления не уходили прежнему.
    """
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Пустой push-токен")
    platform = payload.platform if payload.platform in PLATFORMS else "android"

    existing = db.query(models.DeviceToken).filter(models.DeviceToken.token == token).first()
    if existing:
        existing.user_id = current_user.id
        existing.platform = platform
    else:
        db.add(
            models.DeviceToken(
                user_id=current_user.id,
                token=token,
                platform=platform,
            )
        )

    try:
        db.commit()
    except IntegrityError:
        # Параллельная регистрация того же токена — повторяем обновлением.
        db.rollback()
        existing = db.query(models.DeviceToken).filter(models.DeviceToken.token == token).first()
        if existing:
            existing.user_id = current_user.id
            existing.platform = platform
            db.commit()

    return Response(status_code=204)


@router.delete("/devices", status_code=204)
def unregister_device(
    payload: schemas.PushDeviceDelete,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Отвязывает токен: пользователь выключил уведомления или вышел."""
    db.query(models.DeviceToken).filter(
        models.DeviceToken.token == payload.token.strip(),
        models.DeviceToken.user_id == current_user.id,
    ).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=204)
