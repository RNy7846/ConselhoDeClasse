"""Conselhos de Classe e encaminhamentos (Ata Viva)."""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.types import enum_coluna
from app.models.enums import (
    EficaciaEncaminhamento,
    StatusConselho,
    StatusEncaminhamento,
    TipoEncaminhamento,
)

if TYPE_CHECKING:
    from app.models.academic import Aluno, PeriodoLetivo, Turma
    from app.models.sync import Snapshot
    from app.models.user import User


class ConselhoClasse(TimestampMixin, Base):
    """Reunião do conselho de uma turma ao fim de um período.

    `snapshot_id` congela a base de dados usada na reunião, permitindo comparar com o
    conselho seguinte ("Memória do Conselho Anterior").
    """

    __tablename__ = "conselhos_classe"
    __table_args__ = (UniqueConstraint("turma_id", "periodo_id", name="uq_conselho_turma_periodo"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"))
    periodo_id: Mapped[int] = mapped_column(
        ForeignKey("periodos_letivos.id", ondelete="CASCADE"), index=True
    )
    snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("snapshots.id", ondelete="SET NULL"))
    data_reuniao: Mapped[date | None]
    status: Mapped[StatusConselho] = mapped_column(
        enum_coluna(StatusConselho, "status_conselho"), default=StatusConselho.PLANEJADO
    )
    observacoes_gerais: Mapped[str | None] = mapped_column(Text)
    criado_por_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL")
    )

    turma: Mapped[Turma] = relationship()
    periodo: Mapped[PeriodoLetivo] = relationship()
    snapshot: Mapped[Snapshot | None] = relationship()
    criado_por: Mapped[User | None] = relationship()
    encaminhamentos: Mapped[list[EncaminhamentoConselho]] = relationship(
        back_populates="conselho", cascade="all, delete-orphan", passive_deletes=True
    )


class EncaminhamentoConselho(TimestampMixin, Base):
    """Encaminhamento registrado para um aluno durante o conselho."""

    __tablename__ = "encaminhamentos_conselho"

    id: Mapped[int] = mapped_column(primary_key=True)
    conselho_id: Mapped[int] = mapped_column(
        ForeignKey("conselhos_classe.id", ondelete="CASCADE"), index=True
    )
    aluno_id: Mapped[int] = mapped_column(ForeignKey("alunos.id", ondelete="CASCADE"), index=True)
    tipo: Mapped[TipoEncaminhamento] = mapped_column(
        enum_coluna(TipoEncaminhamento, "tipo_encaminhamento")
    )
    descricao: Mapped[str] = mapped_column(Text)
    # Responsável pode ser alguém sem conta na plataforma (ex.: orientadora educacional).
    responsavel_nome: Mapped[str | None] = mapped_column(String(150))
    responsavel_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL")
    )
    prazo: Mapped[date | None]
    status: Mapped[StatusEncaminhamento] = mapped_column(
        enum_coluna(StatusEncaminhamento, "status_encaminhamento"),
        default=StatusEncaminhamento.PENDENTE,
    )
    eficacia: Mapped[EficaciaEncaminhamento] = mapped_column(
        enum_coluna(EficaciaEncaminhamento, "eficacia_encaminhamento"),
        default=EficaciaEncaminhamento.NAO_AVALIADO,
    )
    avaliacao_resultado: Mapped[str | None] = mapped_column(Text)
    criado_por_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL")
    )

    conselho: Mapped[ConselhoClasse] = relationship(back_populates="encaminhamentos")
    aluno: Mapped[Aluno] = relationship()
    responsavel: Mapped[User | None] = relationship(foreign_keys=[responsavel_id])
    criado_por: Mapped[User | None] = relationship(foreign_keys=[criado_por_id])
