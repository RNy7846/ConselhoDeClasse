"""Dependências comuns: sessão do banco, usuário autenticado e RBAC."""

from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Annotated, cast

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.interfaces import LoaderOption

from app.core.config import Settings
from app.core.errors import ErroApi
from app.core.security import TokenInvalidoError, decodificar_token
from app.models.enums import PerfilUsuario
from app.models.user import EscopoAcesso, User

_bearer = HTTPBearer(auto_error=False)


def opcoes_carregar_usuario() -> list[LoaderOption]:
    """Carrega escopos com nomes (necessário para serializar UsuarioOut em modo async)."""
    escopos = selectinload(User.escopos)
    return [
        escopos.selectinload(EscopoAcesso.curso),
        escopos.selectinload(EscopoAcesso.turma),
        escopos.selectinload(EscopoAcesso.disciplina),
    ]


def get_settings_app(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def get_sessionmaker_app(request: Request) -> async_sessionmaker[AsyncSession]:
    return cast(async_sessionmaker[AsyncSession], request.app.state.sessionmaker)


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    async with get_sessionmaker_app(request)() as session:
        yield session


Db = Annotated[AsyncSession, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings_app)]


def _nao_autenticado(
    mensagem: str = "Sessão expirada ou inválida. Faça login novamente.",
) -> ErroApi:
    return ErroApi(401, mensagem, "nao_autenticado", headers={"WWW-Authenticate": "Bearer"})


async def get_usuario_atual(
    db: Db,
    settings: Config,
    credenciais: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    """Usuário do token (pode estar com troca de senha pendente)."""
    if credenciais is None:
        raise _nao_autenticado("Não autenticado.")
    try:
        dados = decodificar_token(
            credenciais.credentials, segredo=settings.jwt_secret, algoritmo=settings.jwt_algorithm
        )
        usuario_id = int(dados["sub"])
    except (TokenInvalidoError, ValueError):
        raise _nao_autenticado() from None
    usuario = await db.get(User, usuario_id, options=opcoes_carregar_usuario())
    if usuario is None or not usuario.is_active or usuario.token_version != dados["ver"]:
        raise _nao_autenticado()
    return usuario


UsuarioComTrocaPendente = Annotated[User, Depends(get_usuario_atual)]


async def get_usuario_liberado(usuario: UsuarioComTrocaPendente) -> User:
    if usuario.deve_trocar_senha:
        raise ErroApi(403, "Troque sua senha para continuar.", "troca_senha_obrigatoria")
    return usuario


UsuarioAtual = Annotated[User, Depends(get_usuario_liberado)]


def exigir_perfil(*perfis: PerfilUsuario) -> Callable[[User], Awaitable[User]]:
    async def dependencia(usuario: UsuarioAtual) -> User:
        if usuario.perfil not in perfis:
            raise ErroApi(403, "Seu perfil não tem permissão para esta ação.", "sem_permissao")
        return usuario

    return dependencia


Gestao = Annotated[User, Depends(exigir_perfil(PerfilUsuario.GESTAO))]
GestaoOuCoordenacao = Annotated[
    User, Depends(exigir_perfil(PerfilUsuario.GESTAO, PerfilUsuario.COORDENACAO))
]


def ip_cliente(request: Request) -> str | None:
    return request.client.host if request.client else None


def user_agent(request: Request) -> str | None:
    return request.headers.get("user-agent")
