"""Conselho de Classe: agenda, Modo Telão (pauta), Ata Viva e memória do conselho anterior.

Leitura: qualquer perfil com acesso à turma. Escrita: gestão e coordenação da turma.
Encaminhamentos só são criados ou excluídos enquanto o conselho não foi concluído; o
acompanhamento (status, eficácia, avaliação) continua editável depois.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.api.deps import Config, Db, GestaoOuCoordenacao, UsuarioAtual
from app.core.errors import ErroApi
from app.models.academic import Matricula, PeriodoLetivo, Turma
from app.models.council import ConselhoClasse, EncaminhamentoConselho
from app.models.enums import StatusConselho, StatusEncaminhamento
from app.models.user import User
from app.schemas.conselhos import (
    ConselhoCreate,
    ConselhoDetalheOut,
    ConselhoOut,
    ConselhoUpdate,
    EncaminhamentoIn,
    EncaminhamentoListaOut,
    EncaminhamentoOut,
    EncaminhamentoUpdate,
    MemoriaOut,
    OrdemPauta,
    PautaOut,
)
from app.services.configuracao import obter_parametros
from app.services.conselho import (
    FiltroEncaminhamentos,
    conselho_detalhe_out,
    conselho_out,
    encaminhamento_out,
    montar_memoria,
    montar_pauta,
    obter_conselho,
    opcoes_conselho,
    ultimo_snapshot_id,
)
from app.services.conselho import listar_encaminhamentos as listar_encaminhamentos_servico
from app.services.escopo import resolver_escopo
from app.services.painel import parametros_analiticos

router = APIRouter(tags=["Conselho de Classe"])

CONCLUIDO = "Este conselho já foi concluído: reabra-o para alterar a ata."


@router.get("/conselhos", response_model=list[ConselhoOut])
async def listar(
    usuario: UsuarioAtual,
    db: Db,
    turma_id: Annotated[int | None, Query(gt=0)] = None,
    ano_letivo: Annotated[int | None, Query(ge=2000, le=2100)] = None,
) -> list[ConselhoOut]:
    escopo = await resolver_escopo(db, usuario)
    consulta = (
        select(ConselhoClasse)
        .join(PeriodoLetivo, PeriodoLetivo.id == ConselhoClasse.periodo_id)
        .join(Turma, Turma.id == ConselhoClasse.turma_id)
        .options(*opcoes_conselho())
        .order_by(PeriodoLetivo.ano_letivo.desc(), PeriodoLetivo.ordem.desc(), Turma.nome)
    )
    if turma_id is not None:
        consulta = consulta.where(ConselhoClasse.turma_id == turma_id)
    if ano_letivo is not None:
        consulta = consulta.where(PeriodoLetivo.ano_letivo == ano_letivo)
    if not escopo.acesso_total:
        consulta = consulta.where(ConselhoClasse.turma_id.in_(escopo.turma_ids))
    return [conselho_out(c) for c in await db.scalars(consulta)]


@router.post("/conselhos", response_model=ConselhoDetalheOut, status_code=201)
async def criar(
    payload: ConselhoCreate, usuario: GestaoOuCoordenacao, db: Db
) -> ConselhoDetalheOut:
    escopo = await resolver_escopo(db, usuario)
    turma = await db.get(Turma, payload.turma_id)
    if turma is None:
        raise ErroApi(404, "Turma não encontrada.", "nao_encontrado")
    if not escopo.pode_ver_turma(turma.id):
        raise ErroApi(403, "Você não tem acesso a esta turma.", "sem_permissao")
    periodo = await db.get(PeriodoLetivo, payload.periodo_id)
    if periodo is None or periodo.ano_letivo != turma.ano_letivo:
        raise ErroApi(422, "Período letivo inválido para esta turma.", "periodo_invalido")

    conselho = ConselhoClasse(
        turma_id=turma.id,
        periodo_id=periodo.id,
        data_reuniao=payload.data_reuniao,
        observacoes_gerais=payload.observacoes_gerais,
        status=StatusConselho.PLANEJADO,
        snapshot_id=await ultimo_snapshot_id(db),
        criado_por_id=usuario.id,
    )
    # Mensagem montada antes do commit: o rollback expira os objetos carregados.
    duplicado = ErroApi(
        409, f"Já existe um conselho da {turma.nome} para o {periodo.nome}.", "conselho_existente"
    )
    db.add(conselho)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise duplicado from None
    return conselho_detalhe_out(await obter_conselho(db, conselho.id, escopo))


@router.get("/conselhos/{conselho_id}", response_model=ConselhoDetalheOut)
async def obter(conselho_id: int, usuario: UsuarioAtual, db: Db) -> ConselhoDetalheOut:
    escopo = await resolver_escopo(db, usuario)
    return conselho_detalhe_out(await obter_conselho(db, conselho_id, escopo))


@router.patch("/conselhos/{conselho_id}", response_model=ConselhoDetalheOut)
async def atualizar(
    conselho_id: int, payload: ConselhoUpdate, usuario: GestaoOuCoordenacao, db: Db
) -> ConselhoDetalheOut:
    escopo = await resolver_escopo(db, usuario)
    conselho = await obter_conselho(db, conselho_id, escopo)
    dados = payload.model_dump(exclude_unset=True)
    if "status" in dados and dados["status"] is None:
        raise ErroApi(422, "Informe um status válido.", "validacao")
    novo_status = dados.get("status")
    if novo_status is not None and novo_status is not conselho.status:
        if novo_status in (StatusConselho.EM_ANDAMENTO, StatusConselho.CONCLUIDO):
            # Congela a base usada na reunião (memória para o próximo conselho).
            conselho.snapshot_id = await ultimo_snapshot_id(db)
        conselho.status = novo_status
    if "data_reuniao" in dados:
        conselho.data_reuniao = dados["data_reuniao"]
    if "observacoes_gerais" in dados:
        conselho.observacoes_gerais = dados["observacoes_gerais"]
    await db.commit()
    return conselho_detalhe_out(await obter_conselho(db, conselho_id, escopo))


@router.get("/conselhos/{conselho_id}/pauta", response_model=PautaOut)
async def pauta(
    conselho_id: int,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    ordem: Annotated[OrdemPauta, Query()] = "risco",
) -> PautaOut:
    escopo = await resolver_escopo(db, usuario)
    conselho = await obter_conselho(db, conselho_id, escopo)
    params = parametros_analiticos(await obter_parametros(db, settings))
    return await montar_pauta(db, escopo, conselho, params, ordem)


@router.get("/conselhos/{conselho_id}/memoria", response_model=MemoriaOut)
async def memoria(conselho_id: int, usuario: UsuarioAtual, db: Db, settings: Config) -> MemoriaOut:
    escopo = await resolver_escopo(db, usuario)
    conselho = await obter_conselho(db, conselho_id, escopo)
    params = parametros_analiticos(await obter_parametros(db, settings))
    return await montar_memoria(db, escopo, conselho, params)


async def _validar_responsavel(db: Db, responsavel_id: int | None) -> None:
    if responsavel_id is None:
        return
    usuario = await db.get(User, responsavel_id)
    if usuario is None or not usuario.is_active:
        raise ErroApi(422, "Responsável informado não é um usuário ativo.", "responsavel_invalido")


@router.post(
    "/conselhos/{conselho_id}/encaminhamentos", response_model=EncaminhamentoOut, status_code=201
)
async def criar_encaminhamento(
    conselho_id: int, payload: EncaminhamentoIn, usuario: GestaoOuCoordenacao, db: Db
) -> EncaminhamentoOut:
    escopo = await resolver_escopo(db, usuario)
    conselho = await obter_conselho(db, conselho_id, escopo)
    if conselho.status is StatusConselho.CONCLUIDO:
        raise ErroApi(409, CONCLUIDO, "conselho_concluido")
    matriculado = await db.scalar(
        select(Matricula.id).where(
            Matricula.aluno_id == payload.aluno_id, Matricula.turma_id == conselho.turma_id
        )
    )
    if matriculado is None:
        raise ErroApi(422, "O aluno não pertence à turma deste conselho.", "aluno_invalido")
    await _validar_responsavel(db, payload.responsavel_id)
    encaminhamento = EncaminhamentoConselho(
        conselho_id=conselho.id, criado_por_id=usuario.id, **payload.model_dump()
    )
    db.add(encaminhamento)
    await db.commit()
    return encaminhamento_out(await _obter_encaminhamento(db, encaminhamento.id))


async def _obter_encaminhamento(db: Db, encaminhamento_id: int) -> EncaminhamentoConselho:
    encaminhamento = await db.get(
        EncaminhamentoConselho,
        encaminhamento_id,
        options=[
            selectinload(EncaminhamentoConselho.aluno),
            selectinload(EncaminhamentoConselho.criado_por),
            selectinload(EncaminhamentoConselho.conselho),
        ],
        populate_existing=True,
    )
    if encaminhamento is None:
        raise ErroApi(404, "Encaminhamento não encontrado.", "nao_encontrado")
    return encaminhamento


async def _encaminhamento_editavel(
    db: Db, encaminhamento_id: int, usuario: User
) -> EncaminhamentoConselho:
    encaminhamento = await _obter_encaminhamento(db, encaminhamento_id)
    escopo = await resolver_escopo(db, usuario)
    if not escopo.pode_ver_turma(encaminhamento.conselho.turma_id):
        raise ErroApi(403, "Você não tem acesso a esta turma.", "sem_permissao")
    return encaminhamento


_OBRIGATORIOS: Sequence[str] = ("tipo", "descricao", "status", "eficacia")


@router.get("/encaminhamentos", response_model=list[EncaminhamentoListaOut])
async def listar_encaminhamentos(
    usuario: UsuarioAtual,
    db: Db,
    status: Annotated[list[StatusEncaminhamento] | None, Query(max_length=4)] = None,
    turma_id: Annotated[int | None, Query(gt=0)] = None,
    aluno_id: Annotated[int | None, Query(gt=0)] = None,
    ano_letivo: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    apenas_vencidos: bool = False,
    limite: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> list[EncaminhamentoListaOut]:
    """Acompanhamento dos encaminhamentos de todos os conselhos visíveis ao usuário."""
    filtro = FiltroEncaminhamentos(status, turma_id, aluno_id, ano_letivo, apenas_vencidos, limite)
    return await listar_encaminhamentos_servico(db, await resolver_escopo(db, usuario), filtro)


@router.patch("/encaminhamentos/{encaminhamento_id}", response_model=EncaminhamentoOut)
async def atualizar_encaminhamento(
    encaminhamento_id: int, payload: EncaminhamentoUpdate, usuario: GestaoOuCoordenacao, db: Db
) -> EncaminhamentoOut:
    encaminhamento = await _encaminhamento_editavel(db, encaminhamento_id, usuario)
    dados = payload.model_dump(exclude_unset=True)
    for campo in _OBRIGATORIOS:
        if campo in dados and dados[campo] is None:
            raise ErroApi(422, f"O campo '{campo}' não pode ficar vazio.", "validacao")
    await _validar_responsavel(db, dados.get("responsavel_id"))
    for campo, valor in dados.items():
        setattr(encaminhamento, campo, valor)
    await db.commit()
    return encaminhamento_out(await _obter_encaminhamento(db, encaminhamento_id))


@router.delete("/encaminhamentos/{encaminhamento_id}", status_code=204)
async def excluir_encaminhamento(
    encaminhamento_id: int, usuario: GestaoOuCoordenacao, db: Db
) -> Response:
    encaminhamento = await _encaminhamento_editavel(db, encaminhamento_id, usuario)
    if encaminhamento.conselho.status is StatusConselho.CONCLUIDO:
        raise ErroApi(409, CONCLUIDO, "conselho_concluido")
    await db.delete(encaminhamento)
    await db.commit()
    return Response(status_code=204)
