from __future__ import annotations

from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, field_validator

from app.core.security import normalizar_email
from app.models.enums import PerfilUsuario

Nome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)]
Senha = Annotated[SecretStr, Field(min_length=1, max_length=128)]


class EscopoIn(BaseModel):
    curso_id: int | None = Field(default=None, gt=0)
    turma_id: int | None = Field(default=None, gt=0)
    disciplina_id: int | None = Field(default=None, gt=0)


class EscopoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    curso_id: int | None
    turma_id: int | None
    disciplina_id: int | None
    curso_nome: str | None
    turma_nome: str | None
    disciplina_nome: str | None


class UsuarioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    nome: str
    perfil: PerfilUsuario
    is_active: bool
    deve_trocar_senha: bool
    ultimo_login_em: datetime | None
    created_at: datetime
    escopos: list[EscopoOut]


class UsuarioCreate(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    email: str = Field(max_length=254)
    nome: Nome
    perfil: PerfilUsuario
    senha_inicial: Senha
    escopos: list[EscopoIn] = Field(default_factory=list, max_length=200)

    @field_validator("email")
    @classmethod
    def _email(cls, valor: str) -> str:
        return normalizar_email(valor)


class UsuarioUpdate(BaseModel):
    nome: Nome | None = None
    perfil: PerfilUsuario | None = None
    is_active: bool | None = None
    escopos: list[EscopoIn] | None = Field(default=None, max_length=200)


class EscoposUpdate(BaseModel):
    escopos: list[EscopoIn] = Field(max_length=200)


class RedefinirSenhaIn(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    nova_senha: Senha
