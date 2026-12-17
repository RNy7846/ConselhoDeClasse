"""Parâmetros institucionais (painel Admin)."""

from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, Request

from app.api.deps import Config, Db, Gestao, UsuarioAtual, ip_cliente, user_agent
from app.models.enums import AcaoAuditoria
from app.models.settings import ConfiguracaoInstitucional
from app.schemas.configuracao import ConfiguracaoIn, ConfiguracaoOut
from app.services.audit import registrar_auditoria
from app.services.configuracao import obter_parametros

router = APIRouter(prefix="/configuracao", tags=["Configuração"])


@router.get("", response_model=ConfiguracaoOut)
async def obter(_: UsuarioAtual, db: Db, settings: Config) -> ConfiguracaoOut:
    return ConfiguracaoOut(**asdict(await obter_parametros(db, settings)))


@router.put("", response_model=ConfiguracaoOut)
async def atualizar(
    payload: ConfiguracaoIn, request: Request, gestor: Gestao, db: Db, settings: Config
) -> ConfiguracaoOut:
    antes = asdict(await obter_parametros(db, settings))
    novos = payload.model_dump()
    cfg = await db.get(ConfiguracaoInstitucional, 1)
    if cfg is None:
        cfg = ConfiguracaoInstitucional(id=1, **novos)
        db.add(cfg)
    else:
        for campo, valor in novos.items():
            setattr(cfg, campo, valor)
    cfg.atualizado_por_id = gestor.id

    alterados = {
        campo: {"de": str(antes[campo]), "para": str(valor)}
        for campo, valor in novos.items()
        if antes[campo] != valor
    }
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.CONFIGURACAO_ALTERADA,
        usuario=gestor,
        recurso_tipo="configuracao_institucional",
        recurso_id=1,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
        detalhes={"alteracoes": alterados},
    )
    await db.commit()
    return ConfiguracaoOut(**asdict(await obter_parametros(db, settings)))
