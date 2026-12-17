"""Trilha de auditoria (LGPD): quem sincronizou, quem exportou dados nominais, etc.

Registros são somente-inclusão. `detalhes` nunca deve conter senhas, tokens ou cookies.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CriadoEmMixin
from app.db.types import enum_coluna
from app.models.enums import AcaoAuditoria


class AuditLog(CriadoEmMixin, Base):
    __tablename__ = "logs_auditoria"
    __table_args__ = (Index("ix_auditoria_acao_data", "acao", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    usuario_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL"), index=True
    )
    # Cópia do e-mail no momento da ação: o log sobrevive à exclusão do usuário.
    usuario_email: Mapped[str | None] = mapped_column(String(254))
    acao: Mapped[AcaoAuditoria] = mapped_column(
        enum_coluna(AcaoAuditoria, "acao_auditoria", com_constraint=False)
    )
    recurso_tipo: Mapped[str | None] = mapped_column(String(60))
    recurso_id: Mapped[str | None] = mapped_column(String(64))
    contem_dados_nominais: Mapped[bool] = mapped_column(default=False)
    detalhes: Mapped[dict[str, Any] | None]
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(255))
