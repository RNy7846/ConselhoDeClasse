"""Conselho de Classe: pauta do Modo Telão, Ata Viva e Memória do Conselho Anterior.

Base de dados de um conselho: enquanto planejado/em andamento usa os dados atuais; ao ser
concluído, a pauta passa a usar a versão congelada no snapshot registrado na reunião.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.interfaces import LoaderOption

from analytics import Parametros
from app.core.errors import ErroApi
from app.models.academic import PeriodoLetivo, Turma
from app.models.council import ConselhoClasse, EncaminhamentoConselho
from app.models.enums import EficaciaEncaminhamento, StatusConselho, StatusEncaminhamento
from app.models.sync import Snapshot
from app.schemas.conselhos import (
    ConselhoDetalheOut,
    ConselhoOut,
    DisciplinaPautaOut,
    EncaminhamentoListaOut,
    EncaminhamentoOut,
    ItemPautaOut,
    MemoriaAlunoOut,
    MemoriaOut,
    OrdemPauta,
    PautaOut,
)
from app.schemas.painel import ItemRef, PeriodoRef
from app.services.escopo import EscopoEfetivo
from app.services.painel import (
    AnaliseAluno,
    BaseAnalitica,
    analisar_turma,
    calcular_kpis,
    carregar_base,
    ordem_prioridade,
    parametros_out,
    queda_out,
    resumo_aluno_out,
)

ABERTOS = (StatusEncaminhamento.PENDENTE, StatusEncaminhamento.EM_ANDAMENTO)


def opcoes_conselho() -> list[LoaderOption]:
    encaminhamentos = selectinload(ConselhoClasse.encaminhamentos)
    return [
        selectinload(ConselhoClasse.turma),
        selectinload(ConselhoClasse.periodo),
        selectinload(ConselhoClasse.criado_por),
        encaminhamentos.selectinload(EncaminhamentoConselho.aluno),
        encaminhamentos.selectinload(EncaminhamentoConselho.criado_por),
    ]


def encaminhamento_out(e: EncaminhamentoConselho) -> EncaminhamentoOut:
    return EncaminhamentoOut(
        id=e.id,
        conselho_id=e.conselho_id,
        aluno_id=e.aluno_id,
        aluno_nome=e.aluno.nome_exibicao,
        tipo=e.tipo,
        descricao=e.descricao,
        responsavel_nome=e.responsavel_nome,
        responsavel_id=e.responsavel_id,
        prazo=e.prazo,
        status=e.status,
        eficacia=e.eficacia,
        avaliacao_resultado=e.avaliacao_resultado,
        criado_por_nome=e.criado_por.nome if e.criado_por else None,
        created_at=e.created_at,
        updated_at=e.updated_at,
    )


def conselho_out(c: ConselhoClasse) -> ConselhoOut:
    p = c.periodo
    return ConselhoOut(
        id=c.id,
        turma=ItemRef(id=c.turma.id, nome=c.turma.nome),
        periodo=PeriodoRef(id=p.id, ordem=p.ordem, nome=p.nome, encerrado=p.encerrado),
        ano_letivo=p.ano_letivo,
        data_reuniao=c.data_reuniao,
        status=c.status,
        observacoes_gerais=c.observacoes_gerais,
        snapshot_id=c.snapshot_id,
        criado_por_nome=c.criado_por.nome if c.criado_por else None,
        created_at=c.created_at,
        updated_at=c.updated_at,
        total_encaminhamentos=len(c.encaminhamentos),
        encaminhamentos_pendentes=sum(1 for e in c.encaminhamentos if e.status in ABERTOS),
    )


def conselho_detalhe_out(c: ConselhoClasse) -> ConselhoDetalheOut:
    return ConselhoDetalheOut(
        **conselho_out(c).model_dump(),
        encaminhamentos=[
            encaminhamento_out(e) for e in sorted(c.encaminhamentos, key=lambda e: e.id)
        ],
    )


async def obter_conselho(
    session: AsyncSession, conselho_id: int, escopo: EscopoEfetivo
) -> ConselhoClasse:
    conselho = await session.get(
        ConselhoClasse, conselho_id, options=opcoes_conselho(), populate_existing=True
    )
    if conselho is None:
        raise ErroApi(404, "Conselho de classe não encontrado.", "nao_encontrado")
    if not escopo.pode_ver_turma(conselho.turma_id):
        raise ErroApi(403, "Você não tem acesso a esta turma.", "sem_permissao")
    return conselho


async def ultimo_snapshot_id(session: AsyncSession) -> int | None:
    return await session.scalar(select(func.max(Snapshot.id)))


async def conselho_anterior(
    session: AsyncSession, conselho: ConselhoClasse
) -> ConselhoClasse | None:
    return await session.scalar(
        select(ConselhoClasse)
        .join(PeriodoLetivo, PeriodoLetivo.id == ConselhoClasse.periodo_id)
        .where(
            ConselhoClasse.turma_id == conselho.turma_id,
            PeriodoLetivo.ordem < conselho.periodo.ordem,
        )
        .order_by(PeriodoLetivo.ordem.desc())
        .limit(1)
        .options(*opcoes_conselho())
    )


async def base_do_conselho(
    session: AsyncSession, escopo: EscopoEfetivo, conselho: ConselhoClasse
) -> tuple[BaseAnalitica, bool]:
    congelada = conselho.status is StatusConselho.CONCLUIDO and conselho.snapshot_id is not None
    base = await carregar_base(
        session,
        escopo,
        conselho.periodo.ano_letivo,
        turma_ids=[conselho.turma_id],
        ate_snapshot=conselho.snapshot_id if congelada else None,
    )
    return base, congelada


def _variacao(antes: float | None, agora: float | None) -> float | None:
    return None if antes is None or agora is None else agora - antes


async def memorias_por_aluno(
    session: AsyncSession,
    escopo: EscopoEfetivo,
    conselho: ConselhoClasse,
    params: Parametros,
    atuais: dict[int, AnaliseAluno],
) -> tuple[ConselhoClasse | None, dict[int, MemoriaAlunoOut]]:
    anterior = await conselho_anterior(session, conselho)
    if anterior is None:
        return None, {}
    base_antes = await carregar_base(
        session,
        escopo,
        anterior.periodo.ano_letivo,
        turma_ids=[anterior.turma_id],
        ate_snapshot=anterior.snapshot_id,
    )
    antes = {
        a.matricula.aluno_id: a
        for a in analisar_turma(
            base_antes, anterior.turma_id, params, anterior.periodo.ordem, "acumulado"
        )
    }
    encaminhamentos: dict[int, list[EncaminhamentoOut]] = {}
    nomes: dict[int, str] = {}
    for e in sorted(anterior.encaminhamentos, key=lambda e: e.id):
        encaminhamentos.setdefault(e.aluno_id, []).append(encaminhamento_out(e))
        nomes[e.aluno_id] = e.aluno.nome_exibicao

    memorias: dict[int, MemoriaAlunoOut] = {}
    for aluno_id in set(atuais) | set(encaminhamentos):
        a_antes, a_agora = antes.get(aluno_id), atuais.get(aluno_id)
        referencia = a_agora or a_antes
        nome = referencia.matricula.nome if referencia else nomes[aluno_id]
        memorias[aluno_id] = MemoriaAlunoOut(
            aluno_id=aluno_id,
            nome=nome,
            encaminhamentos=encaminhamentos.get(aluno_id, []),
            antes=resumo_aluno_out(a_antes.resumo) if a_antes else None,
            agora=resumo_aluno_out(a_agora.resumo) if a_agora else None,
            variacao_media=_variacao(
                a_antes.resumo.media_geral if a_antes else None,
                a_agora.resumo.media_geral if a_agora else None,
            ),
            variacao_frequencia=_variacao(
                a_antes.resumo.frequencia_geral if a_antes else None,
                a_agora.resumo.frequencia_geral if a_agora else None,
            ),
        )
    return anterior, memorias


async def montar_memoria(
    session: AsyncSession, escopo: EscopoEfetivo, conselho: ConselhoClasse, params: Parametros
) -> MemoriaOut:
    base, _ = await base_do_conselho(session, escopo, conselho)
    atuais = {
        a.matricula.aluno_id: a
        for a in analisar_turma(
            base, conselho.turma_id, params, conselho.periodo.ordem, "acumulado"
        )
    }
    anterior, memorias = await memorias_por_aluno(session, escopo, conselho, params, atuais)
    com_encaminhamento = sorted(
        (m for m in memorias.values() if m.encaminhamentos), key=lambda m: m.nome
    )
    todos = [e for m in com_encaminhamento for e in m.encaminhamentos]
    status = Counter(e.status for e in todos)
    eficacia = Counter(e.eficacia for e in todos)
    return MemoriaOut(
        conselho_anterior=conselho_out(anterior) if anterior else None,
        alunos=com_encaminhamento,
        por_status={s: status.get(s, 0) for s in StatusEncaminhamento},
        por_eficacia={e: eficacia.get(e, 0) for e in EficaciaEncaminhamento},
    )


def _ordenar(analises: Sequence[AnaliseAluno], ordem: OrdemPauta) -> list[AnaliseAluno]:
    if ordem == "chamada":
        return sorted(
            analises, key=lambda a: (a.matricula.numero_chamada or 10_000, a.matricula.nome)
        )
    if ordem == "nome":
        return sorted(analises, key=lambda a: a.matricula.nome)
    return sorted(analises, key=lambda a: (*ordem_prioridade(a), a.matricula.nome))


async def montar_pauta(
    session: AsyncSession,
    escopo: EscopoEfetivo,
    conselho: ConselhoClasse,
    params: Parametros,
    ordem: OrdemPauta,
) -> PautaOut:
    base, congelada = await base_do_conselho(session, escopo, conselho)
    ate = conselho.periodo.ordem
    analises = analisar_turma(base, conselho.turma_id, params, ate, "acumulado")
    atuais = {a.matricula.aluno_id: a for a in analises}
    _, memorias = await memorias_por_aluno(session, escopo, conselho, params, atuais)

    deste_conselho: dict[int, list[EncaminhamentoOut]] = {}
    for e in sorted(conselho.encaminhamentos, key=lambda e: e.id):
        deste_conselho.setdefault(e.aluno_id, []).append(encaminhamento_out(e))

    itens = []
    for posicao, a in enumerate(_ordenar(analises, ordem), start=1):
        m = a.matricula
        itens.append(
            ItemPautaOut(
                posicao=posicao,
                aluno_id=m.aluno_id,
                nome=m.nome,
                numero_chamada=m.numero_chamada,
                matricula_sige=m.matricula_sige,
                resumo=resumo_aluno_out(a.resumo),
                disciplinas=[
                    DisciplinaPautaOut(
                        disciplina_id=d,
                        nome=base.disciplinas[d].nome,
                        media=r.media,
                        frequencia=r.frequencia,
                        faltas_restantes=r.faltas_restantes,
                        semaforo=r.semaforo,
                        motivos=list(r.motivos),
                    )
                    for d, r in a.por_disciplina.items()
                ],
                quedas=[queda_out(base, a, d, q) for d, q in a.quedas],
                encaminhamentos=deste_conselho.get(m.aluno_id, []),
                memoria=memorias.get(m.aluno_id),
            )
        )
    return PautaOut(
        conselho=conselho_out(conselho),
        parametros=parametros_out(params),
        periodo_referencia=ate,
        base_dados="congelada" if congelada else "atual",
        ordem=ordem,
        kpis=calcular_kpis(analises, params),
        itens=itens,
    )


@dataclass(frozen=True)
class FiltroEncaminhamentos:
    status: Sequence[StatusEncaminhamento] | None = None
    turma_id: int | None = None
    aluno_id: int | None = None
    ano_letivo: int | None = None
    apenas_vencidos: bool = False
    limite: int = 500


async def listar_encaminhamentos(
    session: AsyncSession, escopo: EscopoEfetivo, filtro: FiltroEncaminhamentos
) -> list[EncaminhamentoListaOut]:
    """Encaminhamentos de todos os conselhos visíveis ao usuário (tela e exportação)."""
    hoje = date.today()
    e = EncaminhamentoConselho
    consulta = (
        select(e, ConselhoClasse, Turma, PeriodoLetivo)
        .join(ConselhoClasse, ConselhoClasse.id == e.conselho_id)
        .join(Turma, Turma.id == ConselhoClasse.turma_id)
        .join(PeriodoLetivo, PeriodoLetivo.id == ConselhoClasse.periodo_id)
        .options(selectinload(e.aluno), selectinload(e.criado_por))
        .order_by(e.prazo.is_(None), e.prazo, e.id)
        .limit(filtro.limite)
    )
    if filtro.status:
        consulta = consulta.where(e.status.in_(filtro.status))
    if filtro.turma_id is not None:
        consulta = consulta.where(ConselhoClasse.turma_id == filtro.turma_id)
    if filtro.aluno_id is not None:
        consulta = consulta.where(e.aluno_id == filtro.aluno_id)
    if filtro.ano_letivo is not None:
        consulta = consulta.where(PeriodoLetivo.ano_letivo == filtro.ano_letivo)
    if filtro.apenas_vencidos:
        consulta = consulta.where(e.prazo < hoje, e.status.in_(ABERTOS))
    if not escopo.acesso_total:
        consulta = consulta.where(ConselhoClasse.turma_id.in_(escopo.turma_ids))
    return [
        EncaminhamentoListaOut(
            **encaminhamento_out(enc).model_dump(),
            turma_id=turma.id,
            turma_nome=turma.nome,
            periodo_nome=periodo.nome,
            ano_letivo=periodo.ano_letivo,
            conselho_status=conselho.status,
            vencido=enc.prazo is not None and enc.prazo < hoje and enc.status in ABERTOS,
        )
        for enc, conselho, turma, periodo in (await session.execute(consulta)).tuples()
    ]
