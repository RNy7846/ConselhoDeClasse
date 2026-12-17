"""Usuários da plataforma e escopos de acesso (RBAC)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CriadoEmMixin, TimestampMixin
from app.db.types import enum_coluna
from app.models.enums import PerfilUsuario

if TYPE_CHECKING:
    from app.models.academic import Curso, Disciplina, Turma


class User(TimestampMixin, Base):
    """Usuário da plataforma. A senha é guardada apenas como hash Argon2id."""

    __tablename__ = "usuarios"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    nome: Mapped[str] = mapped_column(String(150))
    password_hash: Mapped[str] = mapped_column(String(255))
    perfil: Mapped[PerfilUsuario] = mapped_column(enum_coluna(PerfilUsuario, "perfil_usuario"))
    is_active: Mapped[bool] = mapped_column(default=True)
    deve_trocar_senha: Mapped[bool] = mapped_column(default=False)
    # Incrementado ao trocar senha/desativar: invalida JWTs emitidos antes.
    token_version: Mapped[int] = mapped_column(default=0)
    ultimo_login_em: Mapped[datetime | None]

    escopos: Mapped[list[EscopoAcesso]] = relationship(
        back_populates="usuario", cascade="all, delete-orphan", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<User id={self.id} perfil={self.perfil}>"


class EscopoAcesso(CriadoEmMixin, Base):
    """Recorte de dados visível a um usuário `coordenacao` ou `professor`.

    - Coordenação: `curso_id` (todas as turmas do curso) ou `turma_id`.
    - Professor: `turma_id` + `disciplina_id` (apenas o que leciona).
    `gestao` ignora escopos e enxerga tudo.
    """

    __tablename__ = "escopos_acesso"
    __table_args__ = (
        CheckConstraint("curso_id IS NOT NULL OR turma_id IS NOT NULL", name="curso_ou_turma"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    usuario_id: Mapped[int] = mapped_column(
        ForeignKey("usuarios.id", ondelete="CASCADE"), index=True
    )
    curso_id: Mapped[int | None] = mapped_column(ForeignKey("cursos.id", ondelete="CASCADE"))
    turma_id: Mapped[int | None] = mapped_column(ForeignKey("turmas.id", ondelete="CASCADE"))
    disciplina_id: Mapped[int | None] = mapped_column(
        ForeignKey("disciplinas.id", ondelete="CASCADE")
    )

    usuario: Mapped[User] = relationship(back_populates="escopos")
    curso: Mapped[Curso | None] = relationship()
    turma: Mapped[Turma | None] = relationship()
    disciplina: Mapped[Disciplina | None] = relationship()

    # Exigem os relacionamentos carregados (selectinload) - ver app.api.deps.
    @property
    def curso_nome(self) -> str | None:
        return self.curso.nome if self.curso else None

    @property
    def turma_nome(self) -> str | None:
        return self.turma.nome if self.turma else None

    @property
    def disciplina_nome(self) -> str | None:
        return self.disciplina.nome if self.disciplina else None
