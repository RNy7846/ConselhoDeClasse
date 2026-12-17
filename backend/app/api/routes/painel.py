"""Painel analítico: visão geral, turma, ficha do aluno e simulador."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import Config, Db, UsuarioAtual
from app.core.errors import ErroApi
from app.schemas.painel import (
    FichaAlunoOut,
    PainelTurmaOut,
    Recorte,
    SimulacaoOut,
    SimuladorIn,
    VisaoGeralOut,
)
from app.services.configuracao import obter_parametros
from app.services.consultas import ficha_do_aluno, painel_da_turma
from app.services.escopo import resolver_escopo
from app.services.ficha import (
    carregar_ficha_base,
    simulacao_disciplina,
)
from app.services.painel import (
    carregar_base,
    montar_visao_geral,
    parametros_analiticos,
)

router = APIRouter(prefix="/painel", tags=["Painel analítico"])

AnoLetivo = Annotated[int | None, Query(ge=2000, le=2100)]
Periodo = Annotated[
    int | None,
    Query(ge=1, le=6, description="Período de referência (ordem). Padrão: último com notas."),
]
RecorteQ = Annotated[
    Recorte,
    Query(description="acumulado = até o período; periodo = somente o período"),
]
IdOpcional = Annotated[int | None, Query(gt=0)]


@router.get("/visao-geral", response_model=VisaoGeralOut)
async def visao_geral(
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    ano_letivo: AnoLetivo = None,
    curso_id: IdOpcional = None,
    periodo: Periodo = None,
    recorte: RecorteQ = "acumulado",
) -> VisaoGeralOut:
    escopo = await resolver_escopo(db, usuario)
    inst = await obter_parametros(db, settings)
    base = await carregar_base(db, escopo, ano_letivo or inst.ano_letivo_atual, curso_id=curso_id)
    return montar_visao_geral(base, parametros_analiticos(inst), periodo, recorte)


@router.get("/turmas/{turma_id}", response_model=PainelTurmaOut)
async def painel_turma(
    turma_id: int,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    periodo: Periodo = None,
    recorte: RecorteQ = "acumulado",
    disciplina_id: IdOpcional = None,
) -> PainelTurmaOut:
    return await painel_da_turma(db, usuario, settings, turma_id, periodo, recorte, disciplina_id)


@router.get("/alunos/{aluno_id}", response_model=FichaAlunoOut)
async def ficha_aluno(
    aluno_id: int,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    turma_id: IdOpcional = None,
    ano_letivo: AnoLetivo = None,
) -> FichaAlunoOut:
    return await ficha_do_aluno(db, usuario, settings, aluno_id, turma_id, ano_letivo)


@router.post("/simulador", response_model=SimulacaoOut)
async def simulador(
    payload: SimuladorIn, usuario: UsuarioAtual, db: Db, settings: Config
) -> SimulacaoOut:
    escopo = await resolver_escopo(db, usuario)
    if not escopo.pode_ver(payload.turma_id, payload.disciplina_id):
        raise ErroApi(403, "Você não tem acesso a esta turma ou disciplina.", "sem_permissao")
    base, matricula = await carregar_ficha_base(db, escopo, payload.turma_id, payload.aluno_id)
    if (payload.turma_id, payload.disciplina_id) not in base.ofertas:
        raise ErroApi(404, "Disciplina não encontrada nesta turma.", "nao_encontrado")
    inst = await obter_parametros(db, settings)
    return simulacao_disciplina(
        base, matricula, payload.disciplina_id, parametros_analiticos(inst),
        payload.notas_hipoteticas,
    )  # fmt: skip
