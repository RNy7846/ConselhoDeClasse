"""Gestão de usuários e vínculos de acesso (somente perfil gestão)."""

from __future__ import annotations

from collections.abc import Sequence

from fastapi import APIRouter, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Db, Gestao, ip_cliente, opcoes_carregar_usuario, user_agent
from app.core.errors import ErroApi
from app.core.security import SenhaFracaError, hash_password, validar_forca_senha
from app.models.enums import AcaoAuditoria, PerfilUsuario
from app.models.user import EscopoAcesso, User
from app.schemas.usuarios import (
    EscopoIn,
    EscoposUpdate,
    RedefinirSenhaIn,
    UsuarioCreate,
    UsuarioOut,
    UsuarioUpdate,
)
from app.services.audit import registrar_auditoria
from app.services.escopo import validar_escopos

router = APIRouter(prefix="/usuarios", tags=["Usuários"])


def _validar_senha(senha: str) -> None:
    try:
        validar_forca_senha(senha)
    except SenhaFracaError as exc:
        raise ErroApi(422, str(exc), "senha_fraca") from None


async def _carregar(db: AsyncSession, usuario_id: int) -> User:
    usuario = await db.get(
        User, usuario_id, options=opcoes_carregar_usuario(), populate_existing=True
    )
    if usuario is None:
        raise ErroApi(404, "Usuário não encontrado.", "nao_encontrado")
    return usuario


async def _gestores_ativos(db: AsyncSession) -> int:
    total = await db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.perfil == PerfilUsuario.GESTAO, User.is_active.is_(True))
    )
    return int(total or 0)


def _substituir_escopos(usuario: User, escopos: Sequence[EscopoIn]) -> None:
    usuario.escopos.clear()
    vistos: set[tuple[int | None, int | None, int | None]] = set()
    for e in escopos:
        chave = (e.curso_id, e.turma_id, e.disciplina_id)
        if chave not in vistos:
            vistos.add(chave)
            usuario.escopos.append(
                EscopoAcesso(
                    curso_id=e.curso_id, turma_id=e.turma_id, disciplina_id=e.disciplina_id
                )
            )


@router.get("", response_model=list[UsuarioOut])
async def listar(_: Gestao, db: Db) -> Sequence[User]:
    return (
        await db.scalars(select(User).options(*opcoes_carregar_usuario()).order_by(User.nome))
    ).all()


@router.post("", response_model=UsuarioOut, status_code=201)
async def criar(payload: UsuarioCreate, request: Request, gestor: Gestao, db: Db) -> User:
    if await db.scalar(select(User.id).where(User.email == payload.email)):
        raise ErroApi(409, "Já existe um usuário com este e-mail.", "email_em_uso")
    _validar_senha(payload.senha_inicial.get_secret_value())
    await validar_escopos(db, payload.perfil, payload.escopos)

    usuario = User(
        email=payload.email,
        nome=payload.nome,
        perfil=payload.perfil,
        password_hash=hash_password(payload.senha_inicial.get_secret_value()),
        is_active=True,
        deve_trocar_senha=True,
        escopos=[],
    )
    _substituir_escopos(usuario, payload.escopos)
    db.add(usuario)
    await db.flush()
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.USUARIO_CRIADO,
        usuario=gestor,
        recurso_tipo="usuario",
        recurso_id=usuario.id,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
        detalhes={"perfil": payload.perfil.value, "escopos": len(payload.escopos)},
    )
    await db.commit()
    return await _carregar(db, usuario.id)


@router.patch("/{usuario_id}", response_model=UsuarioOut)
async def atualizar(
    usuario_id: int, payload: UsuarioUpdate, request: Request, gestor: Gestao, db: Db
) -> User:
    usuario = await _carregar(db, usuario_id)
    perfil_novo = payload.perfil or usuario.perfil
    ativo_novo = usuario.is_active if payload.is_active is None else payload.is_active

    deixa_de_ser_gestor = (
        usuario.perfil is PerfilUsuario.GESTAO
        and usuario.is_active
        and (perfil_novo is not PerfilUsuario.GESTAO or not ativo_novo)
    )
    if deixa_de_ser_gestor and await _gestores_ativos(db) <= 1:
        raise ErroApi(
            409,
            "Não é possível remover o último usuário ativo com perfil gestão.",
            "ultimo_gestor",
        )

    if payload.escopos is not None:
        await validar_escopos(db, perfil_novo, payload.escopos)
    elif perfil_novo is not usuario.perfil:
        atuais = [
            EscopoIn(curso_id=e.curso_id, turma_id=e.turma_id, disciplina_id=e.disciplina_id)
            for e in usuario.escopos
        ]
        if perfil_novo is PerfilUsuario.GESTAO:
            payload.escopos = []
        else:
            await validar_escopos(db, perfil_novo, atuais)

    mudancas: dict[str, object] = {}
    if payload.nome is not None and payload.nome != usuario.nome:
        mudancas["nome"] = True
        usuario.nome = payload.nome
    if perfil_novo is not usuario.perfil:
        mudancas["perfil"] = {"de": usuario.perfil.value, "para": perfil_novo.value}
        usuario.perfil = perfil_novo
    if ativo_novo != usuario.is_active:
        mudancas["is_active"] = ativo_novo
        usuario.is_active = ativo_novo
    if payload.escopos is not None:
        _substituir_escopos(usuario, payload.escopos)
        mudancas["escopos"] = len(payload.escopos)
    if "perfil" in mudancas or "is_active" in mudancas:
        usuario.token_version += 1  # perfil/ativação mudaram: sessões antigas expiram

    if mudancas:
        registrar_auditoria(
            db,
            acao=AcaoAuditoria.USUARIO_DESATIVADO
            if mudancas.get("is_active") is False
            else AcaoAuditoria.USUARIO_ATUALIZADO,
            usuario=gestor,
            recurso_tipo="usuario",
            recurso_id=usuario.id,
            ip=ip_cliente(request),
            user_agent=user_agent(request),
            detalhes=mudancas,
        )
        await db.commit()
    return await _carregar(db, usuario_id)


@router.put("/{usuario_id}/escopos", response_model=UsuarioOut)
async def definir_escopos(
    usuario_id: int, payload: EscoposUpdate, request: Request, gestor: Gestao, db: Db
) -> User:
    usuario = await _carregar(db, usuario_id)
    await validar_escopos(db, usuario.perfil, payload.escopos)
    _substituir_escopos(usuario, payload.escopos)
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.ESCOPO_ALTERADO,
        usuario=gestor,
        recurso_tipo="usuario",
        recurso_id=usuario.id,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
        detalhes={"escopos": [e.model_dump() for e in payload.escopos]},
    )
    await db.commit()
    return await _carregar(db, usuario_id)


@router.post("/{usuario_id}/redefinir-senha", response_model=UsuarioOut)
async def redefinir_senha(
    usuario_id: int, payload: RedefinirSenhaIn, request: Request, gestor: Gestao, db: Db
) -> User:
    usuario = await _carregar(db, usuario_id)
    _validar_senha(payload.nova_senha.get_secret_value())
    usuario.password_hash = hash_password(payload.nova_senha.get_secret_value())
    usuario.deve_trocar_senha = True
    usuario.token_version += 1
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.SENHA_ALTERADA,
        usuario=gestor,
        recurso_tipo="usuario",
        recurso_id=usuario.id,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
        detalhes={"origem": "redefinicao_pela_gestao"},
    )
    await db.commit()
    return await _carregar(db, usuario_id)
