"""Jobs de sincronização com o SIGE e snapshots resultantes.

Nenhuma coluna aqui guarda credenciais do SIGE (nem usuário, nem senha, nem cookies).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CriadoEmMixin
from app.db.types import enum_coluna
from app.models.enums import ModoColetor, StatusSync, TipoSync

if TYPE_CHECKING:
    from app.models.academic import RegistroAcademico
    from app.models.user import User


class SyncJob(CriadoEmMixin, Base):
    """Execução de uma coleta. Apenas um job pode estar `executando` por vez (índice
    único parcial), o que garante o bloqueio global de concorrência mesmo com múltiplos
    workers."""

    __tablename__ = "sync_jobs"
    __table_args__ = (
        Index(
            "uq_sync_job_unico_executando",
            "status",
            unique=True,
            sqlite_where=text("status = 'executando'"),
            postgresql_where=text("status = 'executando'"),
        ),
        CheckConstraint("progresso >= 0 AND progresso <= 100", name="progresso_intervalo"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tipo: Mapped[TipoSync] = mapped_column(enum_coluna(TipoSync, "tipo_sync"))
    status: Mapped[StatusSync] = mapped_column(
        enum_coluna(StatusSync, "status_sync"), default=StatusSync.NA_FILA, index=True
    )
    modo_coletor: Mapped[ModoColetor] = mapped_column(enum_coluna(ModoColetor, "modo_coletor"))
    # Ex.: {"ano_letivo": 2026, "periodos": [1, 2], "turmas": ["3A-INF"]}
    filtros: Mapped[dict[str, Any]] = mapped_column(default=dict)
    solicitado_por_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL"), index=True
    )

    progresso: Mapped[float] = mapped_column(default=0.0)
    etapa_atual: Mapped[str | None] = mapped_column(String(200))
    mensagem_erro: Mapped[str | None] = mapped_column(Text)
    estatisticas: Mapped[dict[str, Any] | None]
    cancelamento_solicitado: Mapped[bool] = mapped_column(default=False)

    iniciado_em: Mapped[datetime | None]
    finalizado_em: Mapped[datetime | None]

    solicitado_por: Mapped[User | None] = relationship()
    snapshot: Mapped[Snapshot | None] = relationship(back_populates="sync_job")


class Snapshot(CriadoEmMixin, Base):
    """Fotografia dos dados acadêmicos produzida por uma sincronização bem-sucedida."""

    __tablename__ = "snapshots"

    id: Mapped[int] = mapped_column(primary_key=True)
    sync_job_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sync_jobs.id", ondelete="SET NULL"), unique=True
    )
    ano_letivo: Mapped[int] = mapped_column(index=True)
    tipo: Mapped[TipoSync] = mapped_column(enum_coluna(TipoSync, "tipo_snapshot"))
    # Recorte efetivamente coletado: {"periodo_ids": [...], "turma_ids": [...]}
    escopo: Mapped[dict[str, Any]] = mapped_column(default=dict)
    rotulo: Mapped[str | None] = mapped_column(String(120))
    total_registros: Mapped[int] = mapped_column(default=0)

    sync_job: Mapped[SyncJob | None] = relationship(back_populates="snapshot")
    registros: Mapped[list[RegistroAcademico]] = relationship(
        back_populates="snapshot", passive_deletes=True
    )
