"""Registro de eventos de auditoria (LGPD)."""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria
from app.models.user import User

_CHAVE_SENSIVEL = re.compile(
    r"senha|password|passwd|pwd|secret|token|cookie|authorization|credencia", re.IGNORECASE
)


def remover_chaves_sensiveis(dados: Any) -> Any:
    """Remove recursivamente chaves que possam carregar segredos."""
    if isinstance(dados, dict):
        return {
            k: remover_chaves_sensiveis(v)
            for k, v in dados.items()
            if not _CHAVE_SENSIVEL.search(str(k))
        }
    if isinstance(dados, list | tuple):
        return [remover_chaves_sensiveis(v) for v in dados]
    return dados


def registrar_auditoria(
    session: AsyncSession,
    *,
    acao: AcaoAuditoria,
    usuario: User | None = None,
    usuario_id: int | None = None,
    usuario_email: str | None = None,
    recurso_tipo: str | None = None,
    recurso_id: str | int | None = None,
    contem_dados_nominais: bool = False,
    detalhes: dict[str, Any] | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
) -> AuditLog:
    """Adiciona um evento à sessão. O *commit* fica a cargo de quem chama, para que o
    log seja gravado na mesma transação da ação auditada."""
    registro = AuditLog(
        usuario_id=usuario.id if usuario else usuario_id,
        usuario_email=usuario.email if usuario else usuario_email,
        acao=acao,
        recurso_tipo=recurso_tipo,
        recurso_id=str(recurso_id) if recurso_id is not None else None,
        contem_dados_nominais=contem_dados_nominais,
        detalhes=remover_chaves_sensiveis(detalhes) if detalhes else None,
        ip=ip,
        user_agent=(user_agent or "")[:255] or None,
    )
    session.add(registro)
    return registro
