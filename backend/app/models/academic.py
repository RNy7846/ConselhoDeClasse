"""Entidades acadêmicas espelhadas do SIGE.

Cadastros (curso, turma, disciplina, aluno, período) são *upserts* pela chave do SIGE.
As notas/faltas (`RegistroAcademico`) são **imutáveis por snapshot**: cada sincronização
grava uma nova versão e marca a anterior como `is_current = False`, preservando o
histórico para comparar a evolução entre conselhos.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.types import Nota, enum_coluna, utcnow
from app.models.enums import SituacaoMatricula

if TYPE_CHECKING:
    from app.models.sync import Snapshot


class Curso(TimestampMixin, Base):
    __tablename__ = "cursos"

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo_sige: Mapped[str | None] = mapped_column(String(64), unique=True)
    nome: Mapped[str] = mapped_column(String(150), unique=True)

    turmas: Mapped[list[Turma]] = relationship(back_populates="curso")


class PeriodoLetivo(TimestampMixin, Base):
    """Bimestre/trimestre/semestre de um ano letivo (ordem 1..N)."""

    __tablename__ = "periodos_letivos"
    __table_args__ = (
        UniqueConstraint("ano_letivo", "ordem", name="uq_periodo_ano_ordem"),
        CheckConstraint("ordem >= 1 AND ordem <= 6", name="ordem_valida"),
        CheckConstraint("ano_letivo >= 2000 AND ano_letivo <= 2100", name="ano_valido"),
        CheckConstraint(
            "data_inicio IS NULL OR data_fim IS NULL OR data_fim >= data_inicio",
            name="datas_coerentes",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    ano_letivo: Mapped[int] = mapped_column(index=True)
    ordem: Mapped[int]
    nome: Mapped[str] = mapped_column(String(60))
    codigo_sige: Mapped[str | None] = mapped_column(String(64))
    data_inicio: Mapped[date | None]
    data_fim: Mapped[date | None]
    encerrado: Mapped[bool] = mapped_column(default=False)


class Turma(TimestampMixin, Base):
    __tablename__ = "turmas"
    __table_args__ = (UniqueConstraint("codigo_sige", "ano_letivo", name="uq_turma_codigo_ano"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo_sige: Mapped[str] = mapped_column(String(64))
    ano_letivo: Mapped[int] = mapped_column(index=True)
    nome: Mapped[str] = mapped_column(String(120))
    serie: Mapped[str | None] = mapped_column(String(40))
    turno: Mapped[str | None] = mapped_column(String(20))
    curso_id: Mapped[int | None] = mapped_column(
        ForeignKey("cursos.id", ondelete="SET NULL"), index=True
    )
    ativa: Mapped[bool] = mapped_column(default=True)

    curso: Mapped[Curso | None] = relationship(back_populates="turmas")
    ofertas: Mapped[list[OfertaDisciplina]] = relationship(
        back_populates="turma", cascade="all, delete-orphan", passive_deletes=True
    )
    matriculas: Mapped[list[Matricula]] = relationship(
        back_populates="turma", cascade="all, delete-orphan", passive_deletes=True
    )


class Disciplina(TimestampMixin, Base):
    __tablename__ = "disciplinas"

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo_sige: Mapped[str] = mapped_column(String(64), unique=True)
    nome: Mapped[str] = mapped_column(String(150))
    area_conhecimento: Mapped[str | None] = mapped_column(String(80))


class OfertaDisciplina(TimestampMixin, Base):
    """Disciplina ofertada a uma turma (carga horária e professor, como no SIGE)."""

    __tablename__ = "ofertas_disciplina"
    __table_args__ = (
        UniqueConstraint("turma_id", "disciplina_id", name="uq_oferta_turma_disciplina"),
        CheckConstraint(
            "carga_horaria_anual IS NULL OR carga_horaria_anual > 0", name="carga_horaria_positiva"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"))
    disciplina_id: Mapped[int] = mapped_column(
        ForeignKey("disciplinas.id", ondelete="CASCADE"), index=True
    )
    professor_nome: Mapped[str | None] = mapped_column(String(150))
    # Total de aulas previstas no ano: base do limite legal de 25% de faltas.
    carga_horaria_anual: Mapped[int | None]

    turma: Mapped[Turma] = relationship(back_populates="ofertas")
    disciplina: Mapped[Disciplina] = relationship()


class Aluno(TimestampMixin, Base):
    """Estudante. Dados pessoais mínimos (LGPD: minimização)."""

    __tablename__ = "alunos"

    id: Mapped[int] = mapped_column(primary_key=True)
    matricula_sige: Mapped[str] = mapped_column(String(64), unique=True)
    nome: Mapped[str] = mapped_column(String(200))
    nome_social: Mapped[str | None] = mapped_column(String(200))
    responsavel_nome: Mapped[str | None] = mapped_column(String(200))

    matriculas: Mapped[list[Matricula]] = relationship(
        back_populates="aluno", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def nome_exibicao(self) -> str:
        return self.nome_social or self.nome


class Matricula(TimestampMixin, Base):
    """Vínculo aluno ↔ turma no ano letivo (com situação: ativa, transferida...)."""

    __tablename__ = "matriculas"
    __table_args__ = (UniqueConstraint("aluno_id", "turma_id", name="uq_matricula_aluno_turma"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    aluno_id: Mapped[int] = mapped_column(ForeignKey("alunos.id", ondelete="CASCADE"))
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"), index=True)
    situacao: Mapped[SituacaoMatricula] = mapped_column(
        enum_coluna(SituacaoMatricula, "situacao_matricula"), default=SituacaoMatricula.ATIVA
    )
    numero_chamada: Mapped[int | None]

    aluno: Mapped[Aluno] = relationship(back_populates="matriculas")
    turma: Mapped[Turma] = relationship(back_populates="matriculas")


class RegistroAcademico(Base):
    """Nota e faltas de um aluno, numa disciplina, num período - versão de um snapshot.

    Invariante: no máximo um registro `is_current` por (aluno, turma, disciplina, período),
    garantida por índice único parcial (SQLite e PostgreSQL).
    """

    __tablename__ = "registros_academicos"
    __table_args__ = (
        UniqueConstraint(
            "snapshot_id",
            "aluno_id",
            "turma_id",
            "disciplina_id",
            "periodo_id",
            name="uq_registro_snapshot_chave",
        ),
        Index(
            "uq_registro_atual",
            "aluno_id",
            "turma_id",
            "disciplina_id",
            "periodo_id",
            unique=True,
            sqlite_where=text("is_current = 1"),
            postgresql_where=text("is_current = true"),
        ),
        Index("ix_registro_turma_periodo_atual", "turma_id", "periodo_id", "is_current"),
        Index("ix_registro_aluno_atual", "aluno_id", "is_current"),
        CheckConstraint("nota IS NULL OR (nota >= 0 AND nota <= 10)", name="nota_intervalo"),
        CheckConstraint(
            "nota_recuperacao IS NULL OR (nota_recuperacao >= 0 AND nota_recuperacao <= 10)",
            name="nota_recuperacao_intervalo",
        ),
        CheckConstraint("faltas >= 0", name="faltas_nao_negativas"),
        CheckConstraint("aulas_dadas IS NULL OR aulas_dadas >= 0", name="aulas_dadas_validas"),
        CheckConstraint(
            "aulas_previstas IS NULL OR aulas_previstas >= 0", name="aulas_previstas_validas"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(
        ForeignKey("snapshots.id", ondelete="CASCADE"), index=True
    )
    aluno_id: Mapped[int] = mapped_column(ForeignKey("alunos.id", ondelete="CASCADE"))
    turma_id: Mapped[int] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"))
    disciplina_id: Mapped[int] = mapped_column(
        ForeignKey("disciplinas.id", ondelete="CASCADE"), index=True
    )
    periodo_id: Mapped[int] = mapped_column(
        ForeignKey("periodos_letivos.id", ondelete="CASCADE"), index=True
    )

    # Nota NULL = ainda não lançada (diferente de zero!).
    nota: Mapped[float | None] = mapped_column(Nota())
    nota_recuperacao: Mapped[float | None] = mapped_column(Nota())
    faltas: Mapped[int] = mapped_column(default=0)
    aulas_dadas: Mapped[int | None]
    aulas_previstas: Mapped[int | None]
    situacao_sige: Mapped[str | None] = mapped_column(String(60))

    is_current: Mapped[bool] = mapped_column(default=True)
    coletado_em: Mapped[datetime] = mapped_column(default=utcnow)

    snapshot: Mapped[Snapshot] = relationship(back_populates="registros")
    aluno: Mapped[Aluno] = relationship()
    turma: Mapped[Turma] = relationship()
    disciplina: Mapped[Disciplina] = relationship()
    periodo: Mapped[PeriodoLetivo] = relationship()

    @property
    def nota_efetiva(self) -> float | None:
        """Maior valor entre a nota do período e a recuperação paralela."""
        valores = [v for v in (self.nota, self.nota_recuperacao) if v is not None]
        return max(valores) if valores else None
