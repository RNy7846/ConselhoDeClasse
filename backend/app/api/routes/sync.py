"""Sincronização com o SIGE: disparo, fila, histórico, cancelamento e progresso ao vivo (SSE).

O streaming usa `fetch` no frontend (não EventSource), para enviar o token no cabeçalho
Authorization em vez de expô-lo na URL. Reconexões podem informar `Last-Event-ID`.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from typing import Annotated, cast

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.deps import (
    Config,
    Db,
    Gestao,
    GestaoOuCoordenacao,
    UsuarioAtual,
    ip_cliente,
    user_agent,
)
from app.core.errors import ErroApi
from app.models.enums import StatusSync
from app.models.sync import SyncJob
from app.schemas.sync import SyncIn, SyncJobOut, SyncStatusOut
from app.services.configuracao import obter_parametros
from app.services.sync import GerenciadorSync
from app.services.sync.eventos import formatar_sse
from scraper.models import CredenciaisSige, FiltroColeta

router = APIRouter(prefix="/sync", tags=["Sincronização"])

KEEPALIVE_S = 15.0


def _gerenciador(request: Request) -> GerenciadorSync:
    return cast(GerenciadorSync, request.app.state.sync)


def _para_saida(job: SyncJob, gerenciador: GerenciadorSync) -> SyncJobOut:
    status, progresso, etapa = job.status, job.progresso, job.etapa_atual
    ex = gerenciador.execucao(job.id)
    if ex is not None and not job.status.finalizado:
        # O banco recebe o progresso de tempos em tempos; a memória é mais atual.
        status, progresso, etapa = ex.status, max(progresso, ex.progresso), ex.etapa or etapa
    return SyncJobOut(
        id=job.id,
        tipo=job.tipo,
        status=status,
        modo_coletor=job.modo_coletor,
        filtros=job.filtros or {},
        progresso=round(progresso, 1),
        etapa_atual=etapa,
        mensagem_erro=job.mensagem_erro,
        estatisticas=job.estatisticas,
        solicitado_por_nome=job.solicitado_por.nome if job.solicitado_por else None,
        created_at=job.created_at,
        iniciado_em=job.iniciado_em,
        finalizado_em=job.finalizado_em,
        posicao_fila=gerenciador.posicao_na_fila(job.id),
    )


async def _obter_job(db: Db, job_id: uuid.UUID) -> SyncJob:
    job = await db.get(
        SyncJob, job_id, options=[selectinload(SyncJob.solicitado_por)], populate_existing=True
    )
    if job is None:
        raise ErroApi(404, "Sincronização não encontrada.", "nao_encontrado")
    return job


@router.post("", response_model=SyncJobOut, status_code=202)
async def iniciar(
    payload: SyncIn, request: Request, gestor: Gestao, db: Db, settings: Config
) -> SyncJobOut:
    params = await obter_parametros(db, settings)
    if settings.sige_collector_mode == "playwright" and not params.sige_base_url:
        raise ErroApi(
            422,
            "Configure a URL do SIGE no painel de configuração antes de sincronizar.",
            "sige_nao_configurado",
        )
    filtro = FiltroColeta(
        ano_letivo=payload.ano_letivo or params.ano_letivo_atual,
        periodos=tuple(sorted(set(payload.periodos))) if payload.periodos else None,
        turmas=tuple(dict.fromkeys(payload.turmas)) if payload.turmas else None,
    )
    # A partir daqui as credenciais vivem só neste objeto, descartado após o login.
    credenciais = CredenciaisSige(
        payload.credenciais.usuario, payload.credenciais.senha.get_secret_value()
    )
    gerenciador = _gerenciador(request)
    job_id = await gerenciador.iniciar(
        usuario=gestor,
        tipo=payload.tipo,
        filtro=filtro,
        credenciais=credenciais,
        ip=ip_cliente(request),
        user_agent=user_agent(request),
    )
    return _para_saida(await _obter_job(db, job_id), gerenciador)


@router.get("", response_model=list[SyncJobOut])
async def listar(
    request: Request,
    _: GestaoOuCoordenacao,
    db: Db,
    limite: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[SyncJobOut]:
    jobs = await db.scalars(
        select(SyncJob)
        .options(selectinload(SyncJob.solicitado_por))
        .order_by(SyncJob.created_at.desc())
        .limit(limite)
    )
    gerenciador = _gerenciador(request)
    return [_para_saida(job, gerenciador) for job in jobs]


@router.get("/status", response_model=SyncStatusOut)
async def status_atual(request: Request, _: UsuarioAtual, db: Db) -> SyncStatusOut:
    gerenciador = _gerenciador(request)
    carregar = selectinload(SyncJob.solicitado_por)
    executando = await db.scalar(
        select(SyncJob).options(carregar).where(SyncJob.status == StatusSync.EXECUTANDO)
    )
    na_fila = await db.scalars(
        select(SyncJob)
        .options(carregar)
        .where(SyncJob.status == StatusSync.NA_FILA)
        .order_by(SyncJob.created_at)
    )
    ultima = await db.scalar(
        select(SyncJob)
        .options(carregar)
        .where(SyncJob.status == StatusSync.CONCLUIDA)
        .order_by(SyncJob.finalizado_em.desc())
        .limit(1)
    )
    return SyncStatusOut(
        modo_coletor=gerenciador.modo_coletor,
        em_execucao=_para_saida(executando, gerenciador) if executando else None,
        na_fila=[_para_saida(j, gerenciador) for j in na_fila],
        ultima_concluida=_para_saida(ultima, gerenciador) if ultima else None,
    )


@router.get("/{job_id}", response_model=SyncJobOut)
async def obter(job_id: uuid.UUID, request: Request, _: GestaoOuCoordenacao, db: Db) -> SyncJobOut:
    return _para_saida(await _obter_job(db, job_id), _gerenciador(request))


@router.post("/{job_id}/cancelar", response_model=SyncJobOut)
async def cancelar(job_id: uuid.UUID, request: Request, gestor: Gestao, db: Db) -> SyncJobOut:
    gerenciador = _gerenciador(request)
    await gerenciador.cancelar(
        job_id, usuario=gestor, ip=ip_cliente(request), user_agent=user_agent(request)
    )
    return _para_saida(await _obter_job(db, job_id), gerenciador)


@router.get(
    "/{job_id}/stream",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def stream(
    job_id: uuid.UUID,
    request: Request,
    _: GestaoOuCoordenacao,
    db: Db,
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID", max_length=20)] = None,
) -> StreamingResponse:
    """Eventos `status`, `progresso`, `log` e `fim` (texto em JSON no campo data)."""
    gerenciador = _gerenciador(request)
    resumo = _para_saida(await _obter_job(db, job_id), gerenciador)
    # Libera a conexão com o banco: o stream pode durar minutos.
    await db.close()

    desde = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
    canal = gerenciador.canal(job_id)

    async def gerar() -> AsyncIterator[str]:
        yield "retry: 3000\n\n"
        if canal is None:
            # Execução antiga (ou de antes de um reinício): só o estado final registrado.
            if desde < 1:
                finalizado = resumo.status.finalizado
                yield formatar_sse(
                    {
                        "seq": 1,
                        "tipo": "fim" if finalizado else "status",
                        "job_id": str(job_id),
                        "status": resumo.status.value,
                        "progresso": resumo.progresso,
                        "mensagem": resumo.mensagem_erro
                        or resumo.etapa_atual
                        or "Acompanhamento ao vivo indisponível para esta sincronização.",
                        "nivel": "info" if resumo.status is StatusSync.CONCLUIDA else "aviso",
                        "estatisticas": resumo.estatisticas,
                    }
                )
            return
        async for evento in canal.assinar(desde=desde, keepalive_s=KEEPALIVE_S):
            yield ": keepalive\n\n" if evento is None else formatar_sse(evento)

    return StreamingResponse(
        gerar(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
