"""Ficha individual do aluno: histórico por período, simulador e encaminhamentos."""

from __future__ import annotations

from collections.abc import Mapping

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from analytics import Parametros, detectar_quedas, frequencia, media, simular
from app.core.errors import ErroApi
from app.models.academic import Matricula, PeriodoLetivo, Turma
from app.models.council import ConselhoClasse, EncaminhamentoConselho
from app.models.enums import SituacaoMatricula
from app.schemas.painel import (
    AlunoInfoOut,
    DisciplinaFichaOut,
    EncaminhamentoHistoricoOut,
    EvolucaoOut,
    FichaAlunoOut,
    LancamentoOut,
    SimulacaoOut,
    TurmaDoAlunoOut,
)
from app.services.escopo import EscopoEfetivo
from app.services.painel import (
    BaseAnalitica,
    MatriculaInfo,
    analisar_aluno,
    carregar_base,
    medias_turma_por_periodo,
    parametros_out,
    queda_out,
    resumo_aluno_out,
    resumo_disciplina_out,
    simulacao_out,
    turma_info_out,
)

NAO_ENCONTRADO = "Aluno não encontrado nas turmas que você acessa."


async def localizar_turma_do_aluno(
    session: AsyncSession,
    escopo: EscopoEfetivo,
    aluno_id: int,
    ano_letivo: int,
    turma_id: int | None = None,
) -> tuple[int, list[TurmaDoAlunoOut]]:
    """Turma usada na ficha (a informada ou a matrícula ativa) e as demais do ano."""
    linhas = (
        await session.execute(
            select(Matricula, Turma)
            .join(Turma, Turma.id == Matricula.turma_id)
            .where(Matricula.aluno_id == aluno_id, Turma.ano_letivo == ano_letivo)
            .order_by(Matricula.updated_at.desc())
        )
    ).tuples()
    visiveis = [(m, t) for m, t in linhas if escopo.pode_ver_turma(t.id)]
    if not visiveis:
        raise ErroApi(404, NAO_ENCONTRADO, "nao_encontrado")
    turmas = [TurmaDoAlunoOut(turma_id=t.id, nome=t.nome, situacao=m.situacao) for m, t in visiveis]
    if turma_id is not None:
        if all(t.id != turma_id for _, t in visiveis):
            raise ErroApi(404, NAO_ENCONTRADO, "nao_encontrado")
        return turma_id, turmas
    ativa = next((t.id for m, t in visiveis if m.situacao is SituacaoMatricula.ATIVA), None)
    return ativa or visiveis[0][1].id, turmas


async def encaminhamentos_do_aluno(
    session: AsyncSession, escopo: EscopoEfetivo, aluno_id: int
) -> list[EncaminhamentoHistoricoOut]:
    linhas = (
        await session.execute(
            select(EncaminhamentoConselho, ConselhoClasse, Turma, PeriodoLetivo)
            .join(ConselhoClasse, ConselhoClasse.id == EncaminhamentoConselho.conselho_id)
            .join(Turma, Turma.id == ConselhoClasse.turma_id)
            .join(PeriodoLetivo, PeriodoLetivo.id == ConselhoClasse.periodo_id)
            .where(EncaminhamentoConselho.aluno_id == aluno_id)
            .order_by(
                PeriodoLetivo.ano_letivo.desc(),
                PeriodoLetivo.ordem.desc(),
                EncaminhamentoConselho.id,
            )
        )
    ).tuples()
    return [
        EncaminhamentoHistoricoOut(
            id=e.id,
            conselho_id=c.id,
            turma_nome=t.nome,
            periodo_nome=f"{p.nome} / {p.ano_letivo}",
            tipo=e.tipo.value,
            descricao=e.descricao,
            responsavel_nome=e.responsavel_nome,
            prazo=e.prazo.isoformat() if e.prazo else None,
            status=e.status.value,
            eficacia=e.eficacia.value,
        )
        for e, c, t, p in linhas
        if escopo.pode_ver_turma(t.id)
    ]


def simulacao_disciplina(
    base: BaseAnalitica,
    matricula: MatriculaInfo,
    disciplina_id: int,
    params: Parametros,
    hipoteticas: Mapping[int, float] | None = None,
) -> SimulacaoOut:
    lancs = base.lancamentos_de(matricula.turma_id, matricula.aluno_id, disciplina_id)
    return simulacao_out(simular(lancs, params, hipoteticas))


def montar_ficha(
    base: BaseAnalitica,
    matricula: MatriculaInfo,
    params: Parametros,
    outras_turmas: list[TurmaDoAlunoOut],
    encaminhamentos: list[EncaminhamentoHistoricoOut],
    *,
    exibir_responsavel: bool,
) -> FichaAlunoOut:
    turma_id = matricula.turma_id
    disciplinas = base.disciplinas_da_turma(turma_id)
    ate = base.ultimo_periodo_com_notas()
    analise = analisar_aluno(base, matricula, disciplinas, params, ate, "acumulado")
    medias_turma = medias_turma_por_periodo(base, turma_id)

    fichas: list[DisciplinaFichaOut] = []
    todas_quedas = []
    for disc in disciplinas:
        lancs = base.lancamentos_de(turma_id, matricula.aluno_id, disc.id)
        quedas = [queda_out(base, analise, disc.id, q) for q in detectar_quedas(lancs, params)]
        todas_quedas.extend(quedas)
        oferta = base.ofertas[(turma_id, disc.id)]
        fichas.append(
            DisciplinaFichaOut(
                disciplina_id=disc.id,
                nome=disc.nome,
                professor_nome=oferta.professor_nome,
                carga_horaria_anual=oferta.carga_horaria_anual,
                resumo=resumo_disciplina_out(analise.por_disciplina[disc.id]),
                lancamentos=[
                    LancamentoOut(
                        periodo=lc.periodo,
                        periodo_nome=base.nome_periodo(lc.periodo),
                        nota=lc.nota,
                        nota_recuperacao=lc.nota_recuperacao,
                        nota_efetiva=lc.nota_efetiva,
                        faltas=lc.faltas,
                        aulas_dadas=lc.aulas_dadas,
                        aulas_previstas=lc.aulas_previstas,
                        frequencia=lc.frequencia,
                        media_turma=medias_turma.get((disc.id, lc.periodo)),
                    )
                    for lc in lancs
                ],
                quedas=quedas,
                simulacao=simulacao_disciplina(base, matricula, disc.id, params),
            )
        )

    evolucao: list[EvolucaoOut] = []
    for periodo in base.periodos:
        if ate is None or periodo.ordem > ate:
            break
        do_aluno = [
            lc
            for disc in disciplinas
            for lc in base.lancamentos_de(turma_id, matricula.aluno_id, disc.id)
            if lc.periodo == periodo.ordem
        ]
        da_turma = [
            v for (_, ordem), v in medias_turma.items() if ordem == periodo.ordem and v is not None
        ]
        evolucao.append(
            EvolucaoOut(
                periodo=periodo.ordem,
                periodo_nome=periodo.nome,
                media_aluno=media(lc.nota_efetiva for lc in do_aluno),
                media_turma=media(da_turma),
                frequencia_aluno=frequencia(
                    sum(lc.faltas for lc in do_aluno), sum(lc.aulas_dadas or 0 for lc in do_aluno)
                ),
            )
        )

    turma = base.turmas[turma_id]
    return FichaAlunoOut(
        aluno=AlunoInfoOut(
            id=matricula.aluno_id,
            nome=matricula.nome,
            nome_civil=matricula.nome_civil,
            nome_social=matricula.nome_social,
            matricula_sige=matricula.matricula_sige,
            responsavel_nome=matricula.responsavel_nome if exibir_responsavel else None,
        ),
        turma=turma_info_out(turma),
        numero_chamada=matricula.numero_chamada,
        situacao=matricula.situacao,
        outras_turmas=outras_turmas,
        periodos=base.periodos_ref(),
        periodo_referencia=ate,
        parametros=parametros_out(params),
        resumo=resumo_aluno_out(analise.resumo),
        disciplinas=fichas,
        evolucao=evolucao,
        quedas=todas_quedas,
        encaminhamentos=encaminhamentos,
    )


async def carregar_ficha_base(
    session: AsyncSession, escopo: EscopoEfetivo, turma_id: int, aluno_id: int
) -> tuple[BaseAnalitica, MatriculaInfo]:
    turma = await session.get(Turma, turma_id)
    if turma is None:
        raise ErroApi(404, NAO_ENCONTRADO, "nao_encontrado")
    base = await carregar_base(session, escopo, turma.ano_letivo, turma_ids=[turma_id])
    matricula = base.matriculas.get((turma_id, aluno_id))
    if matricula is None:
        raise ErroApi(404, NAO_ENCONTRADO, "nao_encontrado")
    return base, matricula
