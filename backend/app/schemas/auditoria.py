from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.models.enums import AcaoAuditoria


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    usuario_id: int | None
    usuario_email: str | None
    acao: AcaoAuditoria
    recurso_tipo: str | None
    recurso_id: str | None
    contem_dados_nominais: bool
    detalhes: dict[str, Any] | None
    ip: str | None


class PaginaAuditoria(BaseModel):
    total: int
    itens: list[AuditLogOut]
