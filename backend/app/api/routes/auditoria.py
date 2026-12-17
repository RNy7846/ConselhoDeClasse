"""Trilha de auditoria LGPD (somente leitura, perfil gestão)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.api.deps import Db, Gestao
from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria
from app.schemas.auditoria import AuditLogOut, PaginaAuditoria

router = APIRouter(prefix="/auditoria", tags=["Auditoria"])


@router.get("", response_model=PaginaAuditoria)
async def listar(
    _: Gestao,
    db: Db,
    acao: Annotated[list[AcaoAuditoria] | None, Query(max_length=20)] = None,
    usuario_email: Annotated[str | None, Query(min_length=1, max_length=254)] = None,
    apenas_nominais: bool = False,
    limite: Annotated[int, Query(ge=1, le=200)] = 50,
    deslocamento: Annotated[int, Query(ge=0)] = 0,
) -> PaginaAuditoria:
    filtros = []
    if acao:
        filtros.append(AuditLog.acao.in_(acao))
    if usuario_email:
        filtros.append(AuditLog.usuario_email.ilike(f"%{usuario_email.strip()}%"))
    if apenas_nominais:
        filtros.append(AuditLog.contem_dados_nominais.is_(True))
    total = await db.scalar(select(func.count()).select_from(AuditLog).where(*filtros)) or 0
    itens = await db.scalars(
        select(AuditLog)
        .where(*filtros)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(limite)
        .offset(deslocamento)
    )
    return PaginaAuditoria(total=total, itens=[AuditLogOut.model_validate(i) for i in itens])
