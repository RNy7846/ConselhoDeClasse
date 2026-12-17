from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from sqlalchemy import text

from app import __version__
from app.api.deps import Config, Db

router = APIRouter(tags=["Saúde"])


@router.get("/health")
async def health(db: Db, settings: Config) -> dict[str, Any]:
    await db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "versao": __version__,
        "ambiente": settings.environment,
        "modo_coletor": settings.sige_collector_mode,
    }
