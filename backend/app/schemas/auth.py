from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.usuarios import Senha, UsuarioOut


class LoginIn(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    email: str = Field(min_length=3, max_length=254)
    senha: Senha


class TrocarSenhaIn(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    senha_atual: Senha
    nova_senha: Senha


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 - tipo do token, não senha
    expires_in: int
    usuario: UsuarioOut
