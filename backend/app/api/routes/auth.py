"""Autenticação da plataforma (JWT)."""

from __future__ import annotations

from typing import cast

from fastapi import APIRouter, Request
from sqlalchemy import select

from app.api.deps import (
    Config,
    Db,
    UsuarioComTrocaPendente,
    ip_cliente,
    opcoes_carregar_usuario,
    user_agent,
)
from app.core.config import Settings
from app.core.errors import ErroApi
from app.core.rate_limit import LimitadorLogin
from app.core.security import (
    SenhaFracaError,
    criar_token_acesso,
    dummy_password_hash,
    hash_password,
    password_needs_rehash,
    validar_forca_senha,
    verify_password,
)
from app.db.types import utcnow
from app.models.enums import AcaoAuditoria
from app.models.user import User
from app.schemas.auth import LoginIn, TokenOut, TrocarSenhaIn
from app.schemas.usuarios import UsuarioOut
from app.services.audit import registrar_auditoria

router = APIRouter(prefix="/auth", tags=["Autenticação"])


def _token(usuario: User, settings: Settings) -> TokenOut:
    token, expira = criar_token_acesso(
        usuario_id=usuario.id,
        perfil=usuario.perfil.value,
        token_version=usuario.token_version,
        segredo=settings.jwt_secret,
        algoritmo=settings.jwt_algorithm,
        expira_em_minutos=settings.access_token_expire_minutes,
    )
    return TokenOut(
        access_token=token, expires_in=expira, usuario=UsuarioOut.model_validate(usuario)
    )


@router.post("/login", response_model=TokenOut)
async def login(payload: LoginIn, request: Request, db: Db, settings: Config) -> TokenOut:
    limitador = cast(LimitadorLogin, request.app.state.limitador_login)
    email = payload.email.strip().lower()
    ip = ip_cliente(request)

    bloqueio = limitador.segundos_bloqueado(email, ip)
    if bloqueio:
        minutos = max(1, round(bloqueio / 60))
        raise ErroApi(
            429,
            f"Muitas tentativas de login. Tente novamente em cerca de {minutos} minuto(s).",
            "muitas_tentativas",
            headers={"Retry-After": str(bloqueio)},
        )

    usuario = await db.scalar(
        select(User).where(User.email == email).options(*opcoes_carregar_usuario())
    )
    senha = payload.senha.get_secret_value()
    # Sempre verifica um hash (mesmo inexistente) para não revelar e-mails pelo tempo de resposta.
    senha_ok = verify_password(senha, usuario.password_hash if usuario else dummy_password_hash())

    if usuario is None or not senha_ok or not usuario.is_active:
        limitador.registrar_falha(email, ip)
        motivo = "usuario_inativo" if usuario and senha_ok else "credenciais_invalidas"
        registrar_auditoria(
            db,
            acao=AcaoAuditoria.LOGIN_FALHA,
            usuario=usuario,
            usuario_email=email[:254],
            ip=ip,
            user_agent=user_agent(request),
            detalhes={"motivo": motivo},
        )
        await db.commit()
        raise ErroApi(401, "E-mail ou senha inválidos.", "credenciais_invalidas")

    limitador.registrar_sucesso(email)
    if password_needs_rehash(usuario.password_hash):
        usuario.password_hash = hash_password(senha)
    usuario.ultimo_login_em = utcnow()
    registrar_auditoria(
        db, acao=AcaoAuditoria.LOGIN_SUCESSO, usuario=usuario, ip=ip, user_agent=user_agent(request)
    )
    await db.commit()
    return _token(usuario, settings)


@router.get("/me", response_model=UsuarioOut)
async def me(usuario: UsuarioComTrocaPendente) -> User:
    return usuario


@router.post("/trocar-senha", response_model=TokenOut)
async def trocar_senha(
    payload: TrocarSenhaIn,
    request: Request,
    usuario: UsuarioComTrocaPendente,
    db: Db,
    settings: Config,
) -> TokenOut:
    atual = payload.senha_atual.get_secret_value()
    nova = payload.nova_senha.get_secret_value()
    if not verify_password(atual, usuario.password_hash):
        raise ErroApi(400, "A senha atual está incorreta.", "senha_atual_incorreta")
    if nova == atual:
        raise ErroApi(422, "A nova senha deve ser diferente da atual.", "senha_repetida")
    try:
        validar_forca_senha(nova)
    except SenhaFracaError as exc:
        raise ErroApi(422, str(exc), "senha_fraca") from None

    usuario.password_hash = hash_password(nova)
    usuario.deve_trocar_senha = False
    usuario.token_version += 1  # encerra as outras sessões
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.SENHA_ALTERADA,
        usuario=usuario,
        recurso_tipo="usuario",
        recurso_id=usuario.id,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
        detalhes={"origem": "proprio_usuario"},
    )
    await db.commit()
    return _token(usuario, settings)
