"""Painel analítico: carrega os dados do banco (respeitando o escopo) e aplica `analytics`.

Recorte temporal ("período de referência"):
- ``acumulado`` (padrão): tudo até o período de referência: a visão de um conselho;
- ``periodo``: somente o período de referência (faltas restantes não se aplicam).
Sem período informado, usa o último período com nota lançada.
Alunos com matrícula não ativa (transferidos etc.) ficam fora das estatísticas.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from analytics import (
    AlertaQueda,
    Lancamento,
    Parametros,
    Quadrante,
    ResumoAluno,
    ResumoDisciplina,
    Semaforo,
    Simulacao,
    celula_mapa,
    detectar_quedas,
    frequencia,
    media,
    media_abaixo,
    resumir_aluno,
    resumir_disciplina,
)
from app.models.academic import (
    Aluno,
    Disciplina,
    Matricula,
    OfertaDisciplina,
    PeriodoLetivo,
    RegistroAcademico,
    Turma,
)
from app.models.enums import SituacaoMatricula
from app.schemas.painel import (
    AlertaQuedaOut,
    AlunoInativoOut,
    AlunoLinhaOut,
    AlunoPrioritarioOut,
    CelulaMapaOut,
    DisciplinaCriticaOut,
    DisciplinaCurtaOut,
    DisciplinaInfoOut,
    ItemRef,
    KpisOut,
    MapaCalorOut,
    NotaSimuladaOut,
    PainelTurmaOut,
    ParametrosOut,
    PeriodoRef,
    PontoDispersaoOut,
    Recorte,
    ResumoAlunoOut,
    ResumoDisciplinaOut,
    SimulacaoOut,
    TurmaInfoOut,
    TurmaResumoOut,
    VisaoGeralOut,
)
from app.services.configuracao import ParametrosInstitucionais
from app.services.escopo import EscopoEfetivo

LIMITE_PRIORITARIOS = 15
LIMITE_QUEDAS = 50


def parametros_analiticos(p: ParametrosInstitucionais) -> Parametros:
    return Parametros(
        media_minima=p.media_minima,
        frequencia_minima=p.frequencia_minima,
        frequencia_alerta=p.frequencia_alerta,
        queda_brusca_limiar=p.queda_brusca_limiar,
        salto_faltas_pp=p.salto_faltas_pp,
        media_minima_final=p.media_minima_final,
        peso_media_anual=p.peso_media_anual,
        numero_periodos=p.numero_periodos,
    )


def parametros_out(p: Parametros) -> ParametrosOut:
    return ParametrosOut(
        media_minima=p.media_minima,
        frequencia_minima=p.frequencia_minima,
        frequencia_alerta=p.frequencia_alerta,
        margem_limitrofe=p.margem_limitrofe,
        queda_brusca_limiar=p.queda_brusca_limiar,
        salto_faltas_pp=p.salto_faltas_pp,
        media_minima_final=p.media_minima_final,
        peso_media_anual=p.peso_media_anual,
        numero_periodos=p.numero_periodos,
    )


# ------------------------------------------------------------------------ carga
@dataclass(frozen=True)
class MatriculaInfo:
    aluno_id: int
    turma_id: int
    nome: str  # nome social, quando houver
    nome_civil: str
    nome_social: str | None
    matricula_sige: str
    responsavel_nome: str | None
    numero_chamada: int | None
    situacao: SituacaoMatricula

    @property
    def ativa(self) -> bool:
        return self.situacao is SituacaoMatricula.ATIVA


@dataclass
class BaseAnalitica:
    ano_letivo: int
    periodos: list[PeriodoLetivo]
    turmas: dict[int, Turma]
    ofertas: dict[tuple[int, int], OfertaDisciplina]  # (turma, disciplina) visíveis
    disciplinas: dict[int, Disciplina]
    matriculas: dict[tuple[int, int], MatriculaInfo]  # (turma, aluno)
    lancamentos: dict[tuple[int, int, int], list[Lancamento]] = field(default_factory=dict)

    def periodos_ref(self) -> list[PeriodoRef]:
        return [
            PeriodoRef(id=p.id, ordem=p.ordem, nome=p.nome, encerrado=p.encerrado)
            for p in self.periodos
        ]

    def nome_periodo(self, ordem: int) -> str:
        return next((p.nome for p in self.periodos if p.ordem == ordem), f"{ordem}º período")

    def disciplinas_da_turma(self, turma_id: int) -> list[Disciplina]:
        ids = {d for t, d in self.ofertas if t == turma_id}
        return sorted((self.disciplinas[d] for d in ids), key=lambda d: d.nome)

    def alunos_da_turma(self, turma_id: int, *, ativos: bool | None = True) -> list[MatriculaInfo]:
        alunos = [
            m
            for (t, _), m in self.matriculas.items()
            if t == turma_id and (ativos is None or m.ativa == ativos)
        ]
        return sorted(alunos, key=lambda m: (m.numero_chamada or 10_000, m.nome))

    def lancamentos_de(self, turma_id: int, aluno_id: int, disciplina_id: int) -> list[Lancamento]:
        return self.lancamentos.get((turma_id, aluno_id, disciplina_id), [])

    def ultimo_periodo_com_notas(self) -> int | None:
        ordens = [
            lc.periodo
            for (t, a, _), lancs in self.lancamentos.items()
            if (t, a) in self.matriculas and self.matriculas[(t, a)].ativa
            for lc in lancs
            if lc.nota_efetiva is not None
        ]
        return max(ordens, default=None)


async def carregar_base(
    session: AsyncSession,
    escopo: EscopoEfetivo,
    ano_letivo: int,
    *,
    turma_ids: Iterable[int] | None = None,
    curso_id: int | None = None,
    ate_snapshot: int | None = None,
) -> BaseAnalitica:
    """Carrega turmas, ofertas, matrículas e lançamentos visíveis ao usuário.

    `ate_snapshot`: em vez dos registros atuais, usa a versão vigente naquele snapshot
    (base congelada de um conselho já realizado).
    """
    consulta = (
        select(Turma).options(selectinload(Turma.curso)).where(Turma.ano_letivo == ano_letivo)
    )
    if turma_ids is not None:
        consulta = consulta.where(Turma.id.in_(list(turma_ids)))
    if curso_id is not None:
        consulta = consulta.where(Turma.curso_id == curso_id)
    if not escopo.acesso_total:
        consulta = consulta.where(Turma.id.in_(escopo.turma_ids))
    turmas = {t.id: t for t in await session.scalars(consulta)}
    periodos = list(
        await session.scalars(
            select(PeriodoLetivo)
            .where(PeriodoLetivo.ano_letivo == ano_letivo)
            .order_by(PeriodoLetivo.ordem)
        )
    )
    base = BaseAnalitica(ano_letivo, periodos, turmas, {}, {}, {})
    if not turmas:
        return base
    ids = list(turmas)

    for oferta in await session.scalars(
        select(OfertaDisciplina)
        .options(selectinload(OfertaDisciplina.disciplina))
        .where(OfertaDisciplina.turma_id.in_(ids))
    ):
        if escopo.pode_ver(oferta.turma_id, oferta.disciplina_id):
            base.ofertas[(oferta.turma_id, oferta.disciplina_id)] = oferta
            base.disciplinas[oferta.disciplina_id] = oferta.disciplina

    for matricula, aluno in (
        await session.execute(
            select(Matricula, Aluno)
            .join(Aluno, Aluno.id == Matricula.aluno_id)
            .where(Matricula.turma_id.in_(ids))
        )
    ).tuples():
        base.matriculas[(matricula.turma_id, aluno.id)] = MatriculaInfo(
            aluno_id=aluno.id,
            turma_id=matricula.turma_id,
            nome=aluno.nome_exibicao,
            nome_civil=aluno.nome,
            nome_social=aluno.nome_social,
            matricula_sige=aluno.matricula_sige,
            responsavel_nome=aluno.responsavel_nome,
            numero_chamada=matricula.numero_chamada,
            situacao=matricula.situacao,
        )

    r = RegistroAcademico
    colunas = (
        r.turma_id, r.aluno_id, r.disciplina_id, PeriodoLetivo.ordem, r.nota,
        r.nota_recuperacao, r.faltas, r.aulas_dadas, r.aulas_previstas,
    )  # fmt: skip
    consulta_registros = (
        select(*colunas)
        .join(PeriodoLetivo, PeriodoLetivo.id == r.periodo_id)
        .where(r.turma_id.in_(ids), PeriodoLetivo.ano_letivo == ano_letivo)
    )
    if ate_snapshot is None:
        consulta_registros = consulta_registros.where(r.is_current.is_(True))
    else:
        chave = (r.aluno_id, r.turma_id, r.disciplina_id, r.periodo_id)
        vigente = (
            select(*chave, func.max(r.snapshot_id).label("snap"))
            .where(r.snapshot_id <= ate_snapshot, r.turma_id.in_(ids))
            .group_by(*chave)
            .subquery()
        )
        consulta_registros = consulta_registros.join(
            vigente,
            and_(
                r.aluno_id == vigente.c.aluno_id,
                r.turma_id == vigente.c.turma_id,
                r.disciplina_id == vigente.c.disciplina_id,
                r.periodo_id == vigente.c.periodo_id,
                r.snapshot_id == vigente.c.snap,
            ),
        )
    for turma_id, aluno_id, disc_id, ordem, nota, rec, faltas, dadas, previstas in (
        await session.execute(consulta_registros)
    ).tuples():
        if (turma_id, disc_id) in base.ofertas:
            base.lancamentos.setdefault((turma_id, aluno_id, disc_id), []).append(
                Lancamento(ordem, nota, rec, faltas, dadas, previstas)
            )
    for lancs in base.lancamentos.values():
        lancs.sort(key=lambda lc: lc.periodo)
    return base


# --------------------------------------------------------------------- análise
def recortar(lancs: Sequence[Lancamento], ate: int | None, recorte: Recorte) -> list[Lancamento]:
    if ate is None:
        return list(lancs)
    if recorte == "periodo":
        return [lc for lc in lancs if lc.periodo == ate]
    return [lc for lc in lancs if lc.periodo <= ate]


@dataclass
class AnaliseAluno:
    matricula: MatriculaInfo
    por_disciplina: dict[int, ResumoDisciplina]
    resumo: ResumoAluno
    quedas: list[tuple[int, AlertaQueda]]  # (disciplina_id, alerta) no período de referência
    pendentes: int  # lançamentos sem nota no recorte


def _chaves_unicas(disciplinas: Sequence[Disciplina]) -> dict[int, str]:
    nomes: dict[int, str] = {}
    usados: set[str] = set()
    for d in disciplinas:
        nome = d.nome if d.nome not in usados else f"{d.nome} ({d.codigo_sige})"
        usados.add(nome)
        nomes[d.id] = nome
    return nomes


def analisar_aluno(
    base: BaseAnalitica,
    matricula: MatriculaInfo,
    disciplinas: Sequence[Disciplina],
    params: Parametros,
    ate: int | None,
    recorte: Recorte,
) -> AnaliseAluno:
    turma_id = matricula.turma_id
    nomes = _chaves_unicas(disciplinas)
    por_disciplina: dict[int, ResumoDisciplina] = {}
    quedas: list[tuple[int, AlertaQueda]] = []
    pendentes = 0
    for disc in disciplinas:
        todos = base.lancamentos_de(turma_id, matricula.aluno_id, disc.id)
        lancs = recortar(todos, ate, recorte)
        oferta = base.ofertas.get((turma_id, disc.id))
        por_disciplina[disc.id] = resumir_disciplina(
            lancs,
            params,
            oferta.carga_horaria_anual if oferta else None,
            considerar_limite_anual=recorte == "acumulado",
        )
        pendentes += sum(1 for lc in lancs if lc.nota_efetiva is None)
        if ate is not None:
            for alerta in detectar_quedas(recortar(todos, ate, "acumulado"), params):
                if alerta.periodo == ate:
                    quedas.append((disc.id, alerta))
    resumo = resumir_aluno({nomes[d]: r for d, r in por_disciplina.items()}, params)
    return AnaliseAluno(matricula, por_disciplina, resumo, quedas, pendentes)


def analisar_turma(
    base: BaseAnalitica,
    turma_id: int,
    params: Parametros,
    ate: int | None,
    recorte: Recorte,
    disciplina_id: int | None = None,
) -> list[AnaliseAluno]:
    disciplinas = [
        d
        for d in base.disciplinas_da_turma(turma_id)
        if disciplina_id is None or d.id == disciplina_id
    ]
    return [
        analisar_aluno(base, m, disciplinas, params, ate, recorte)
        for m in base.alunos_da_turma(turma_id)
    ]


# ------------------------------------------------------------------ conversões
def resumo_disciplina_out(r: ResumoDisciplina) -> ResumoDisciplinaOut:
    return ResumoDisciplinaOut(
        media=r.media,
        notas_lancadas=r.notas_lancadas,
        faltas=r.faltas,
        aulas_dadas=r.aulas_dadas,
        frequencia=r.frequencia,
        limite_faltas=r.limite_faltas,
        faltas_restantes=r.faltas_restantes,
        faltas_projetadas=r.faltas_projetadas,
        semaforo=r.semaforo,
        motivos=list(r.motivos),
    )


def resumo_aluno_out(r: ResumoAluno) -> ResumoAlunoOut:
    return ResumoAlunoOut(
        media_geral=r.media_geral,
        frequencia_geral=r.frequencia_geral,
        semaforo=r.semaforo,
        disciplinas_vermelho=r.disciplinas_vermelho,
        disciplinas_amarelo=r.disciplinas_amarelo,
        disciplinas_abaixo_media=r.disciplinas_abaixo_media,
        disciplinas_risco_falta=r.disciplinas_risco_falta,
        quadrante=r.quadrante,
        motivos=list(r.motivos),
    )


def queda_out(
    base: BaseAnalitica, analise: AnaliseAluno, disc_id: int, a: AlertaQueda
) -> AlertaQuedaOut:
    m = analise.matricula
    return AlertaQuedaOut(
        aluno_id=m.aluno_id,
        aluno_nome=m.nome,
        turma_id=m.turma_id,
        turma_nome=base.turmas[m.turma_id].nome,
        disciplina_id=disc_id,
        disciplina_nome=base.disciplinas[disc_id].nome,
        tipo=a.tipo,
        periodo=a.periodo,
        referencia=a.referencia,
        atual=a.atual,
        variacao=a.variacao,
        descricao=a.descricao,
    )


def simulacao_out(s: Simulacao) -> SimulacaoOut:
    return SimulacaoOut(
        notas_consideradas=[
            NotaSimuladaOut(periodo=p, nota=n, hipotetica=p in s.periodos_hipoteticos)
            for p, n in s.notas_consideradas.items()
        ],
        periodos_restantes=list(s.periodos_restantes),
        media_atual=s.media_atual,
        nota_necessaria_restantes=s.nota_necessaria_restantes,
        media_projetada=s.media_projetada,
        nota_necessaria_final=s.nota_necessaria_final,
        situacao=s.situacao,
        mensagem=s.mensagem,
        detalhes=list(s.detalhes),
    )


def turma_info_out(turma: Turma) -> TurmaInfoOut:
    return TurmaInfoOut(
        id=turma.id,
        nome=turma.nome,
        ano_letivo=turma.ano_letivo,
        serie=turma.serie,
        turno=turma.turno,
        curso_nome=turma.curso.nome if turma.curso else None,
    )


def calcular_kpis(analises: Sequence[AnaliseAluno], params: Parametros) -> KpisOut:
    contagem = {s: 0 for s in Semaforo}
    for a in analises:
        contagem[a.resumo.semaforo] += 1
    medias_disc = [
        r.media for a in analises for r in a.por_disciplina.values() if r.media is not None
    ]
    abaixo = sum(
        1 for a in analises for r in a.por_disciplina.values() if media_abaixo(r.media, params)
    )
    faltas = sum(r.faltas for a in analises for r in a.por_disciplina.values())
    aulas = sum(r.aulas_dadas for a in analises for r in a.por_disciplina.values())
    return KpisOut(
        alunos=len(analises),
        vermelho=contagem[Semaforo.VERMELHO],
        amarelo=contagem[Semaforo.AMARELO],
        verde=contagem[Semaforo.VERDE],
        sem_dados=contagem[Semaforo.SEM_DADOS],
        media_geral=media(a.resumo.media_geral for a in analises),
        frequencia_geral=frequencia(faltas, aulas),
        percentual_medias_abaixo=abaixo * 100 / len(medias_disc) if medias_disc else None,
        alunos_com_queda=sum(1 for a in analises if a.quedas),
        alertas_queda=sum(len(a.quedas) for a in analises),
        notas_pendentes=sum(a.pendentes for a in analises),
    )


def ordem_prioridade(a: AnaliseAluno) -> tuple[float, ...]:
    r = a.resumo
    return (
        -r.semaforo.gravidade,
        -r.disciplinas_vermelho,
        -len(a.quedas),
        r.media_geral if r.media_geral is not None else 99.0,
    )


def _quedas_ordenadas(
    base: BaseAnalitica, analises: Sequence[AnaliseAluno]
) -> list[AlertaQuedaOut]:
    todas = [(a, d, q) for a in analises for d, q in a.quedas]
    todas.sort(key=lambda t: (t[2].tipo != "nota", -abs(t[2].variacao)))
    return [queda_out(base, a, d, q) for a, d, q in todas[:LIMITE_QUEDAS]]


# ------------------------------------------------------------------- visão geral
def montar_visao_geral(
    base: BaseAnalitica, params: Parametros, periodo: int | None, recorte: Recorte
) -> VisaoGeralOut:
    ate = periodo or base.ultimo_periodo_com_notas()
    turmas = sorted(base.turmas.values(), key=lambda t: t.nome)
    todas: list[AnaliseAluno] = []
    celulas: list[CelulaMapaOut] = []
    resumo_turmas: list[TurmaResumoOut] = []
    for turma in turmas:
        analises = analisar_turma(base, turma.id, params, ate, recorte)
        todas.extend(analises)
        for disc in base.disciplinas_da_turma(turma.id):
            resumos = [a.por_disciplina[disc.id] for a in analises]
            c = celula_mapa([r.media for r in resumos], [r.frequencia for r in resumos], params)
            celulas.append(
                CelulaMapaOut(
                    turma_id=turma.id,
                    disciplina_id=disc.id,
                    media=c.media,
                    alunos_avaliados=c.alunos_avaliados,
                    abaixo_media=c.abaixo_media,
                    percentual_abaixo=c.percentual_abaixo,
                    frequencia_media=c.frequencia_media,
                )
            )
        k = calcular_kpis(analises, params)
        resumo_turmas.append(
            TurmaResumoOut(
                turma_id=turma.id,
                nome=turma.nome,
                curso_nome=turma.curso.nome if turma.curso else None,
                alunos=k.alunos,
                vermelho=k.vermelho,
                amarelo=k.amarelo,
                verde=k.verde,
                sem_dados=k.sem_dados,
                media_geral=k.media_geral,
                frequencia_geral=k.frequencia_geral,
            )
        )

    prioritarios = sorted(
        (a for a in todas if a.resumo.semaforo in (Semaforo.VERMELHO, Semaforo.AMARELO)),
        key=ordem_prioridade,
    )[:LIMITE_PRIORITARIOS]
    disciplinas = sorted(base.disciplinas.values(), key=lambda d: d.nome)
    return VisaoGeralOut(
        ano_letivo=base.ano_letivo,
        periodos=base.periodos_ref(),
        periodo_referencia=ate,
        recorte=recorte,
        parametros=parametros_out(params),
        kpis=calcular_kpis(todas, params),
        mapa_calor=MapaCalorOut(
            turmas=[ItemRef(id=t.id, nome=t.nome) for t in turmas],
            disciplinas=[ItemRef(id=d.id, nome=d.nome) for d in disciplinas],
            celulas=celulas,
        ),
        turmas=resumo_turmas,
        alunos_prioritarios=[
            AlunoPrioritarioOut(
                aluno_id=a.matricula.aluno_id,
                nome=a.matricula.nome,
                turma_id=a.matricula.turma_id,
                turma_nome=base.turmas[a.matricula.turma_id].nome,
                semaforo=a.resumo.semaforo,
                media_geral=a.resumo.media_geral,
                frequencia_geral=a.resumo.frequencia_geral,
                disciplinas_vermelho=a.resumo.disciplinas_vermelho,
                motivos=list(a.resumo.motivos[:3]),
                quedas=[f"{base.disciplinas[d].nome}: {q.descricao}" for d, q in a.quedas],
            )
            for a in prioritarios
        ],
        quedas=_quedas_ordenadas(base, todas),
    )


# ------------------------------------------------------------------ painel turma
def montar_painel_turma(
    base: BaseAnalitica,
    turma_id: int,
    params: Parametros,
    periodo: int | None,
    recorte: Recorte,
    disciplina_id: int | None,
) -> PainelTurmaOut:
    turma = base.turmas[turma_id]
    ate = periodo or base.ultimo_periodo_com_notas()
    disciplinas = base.disciplinas_da_turma(turma_id)
    completas = analisar_turma(base, turma_id, params, ate, recorte)
    filtradas = (
        analisar_turma(base, turma_id, params, ate, recorte, disciplina_id)
        if disciplina_id is not None
        else completas
    )

    criticas: list[DisciplinaCriticaOut] = []
    for disc in disciplinas:
        resumos = [a.por_disciplina[disc.id] for a in completas]
        c = celula_mapa([r.media for r in resumos], [r.frequencia for r in resumos], params)
        oferta = base.ofertas[(turma_id, disc.id)]
        criticas.append(
            DisciplinaCriticaOut(
                disciplina_id=disc.id,
                nome=disc.nome,
                professor_nome=oferta.professor_nome,
                media=c.media,
                percentual_abaixo=c.percentual_abaixo,
                abaixo_media=c.abaixo_media,
                alunos_avaliados=c.alunos_avaliados,
                frequencia_media=c.frequencia_media,
                alunos_vermelho=sum(1 for r in resumos if r.semaforo is Semaforo.VERMELHO),
            )
        )
    criticas.sort(
        key=lambda c: (-(c.percentual_abaixo or 0), c.media if c.media is not None else 99)
    )

    dispersao = [
        PontoDispersaoOut(
            aluno_id=a.matricula.aluno_id,
            nome=a.matricula.nome,
            media=a.resumo.media_geral,
            frequencia=a.resumo.frequencia_geral,
            quadrante=a.resumo.quadrante,
        )
        for a in filtradas
        if a.resumo.media_geral is not None
        and a.resumo.frequencia_geral is not None
        and a.resumo.quadrante is not None
    ]
    quadrantes = dict.fromkeys(Quadrante, 0)
    for ponto in dispersao:
        quadrantes[ponto.quadrante] += 1

    return PainelTurmaOut(
        turma=turma_info_out(turma),
        periodos=base.periodos_ref(),
        periodo_referencia=ate,
        recorte=recorte,
        disciplina_filtro=disciplina_id,
        parametros=parametros_out(params),
        kpis=calcular_kpis(filtradas, params),
        disciplinas=[
            DisciplinaInfoOut(
                id=d.id,
                nome=d.nome,
                professor_nome=base.ofertas[(turma_id, d.id)].professor_nome,
                carga_horaria_anual=base.ofertas[(turma_id, d.id)].carga_horaria_anual,
            )
            for d in disciplinas
        ],
        alunos=[
            AlunoLinhaOut(
                aluno_id=a.matricula.aluno_id,
                nome=a.matricula.nome,
                numero_chamada=a.matricula.numero_chamada,
                matricula_sige=a.matricula.matricula_sige,
                resumo=resumo_aluno_out(a.resumo),
                quedas=len(a.quedas),
                disciplinas=[
                    DisciplinaCurtaOut(
                        disciplina_id=d,
                        media=r.media,
                        frequencia=r.frequencia,
                        faltas_restantes=r.faltas_restantes,
                        semaforo=r.semaforo,
                    )
                    for d, r in a.por_disciplina.items()
                ],
            )
            for a in filtradas
        ],
        alunos_inativos=[
            AlunoInativoOut(aluno_id=m.aluno_id, nome=m.nome, situacao=m.situacao)
            for m in base.alunos_da_turma(turma_id, ativos=False)
        ],
        dispersao=dispersao,
        quadrantes=quadrantes,
        disciplinas_criticas=criticas,
        quedas=_quedas_ordenadas(base, filtradas),
    )


def medias_turma_por_periodo(
    base: BaseAnalitica, turma_id: int
) -> dict[tuple[int, int], float | None]:
    """(disciplina, período) → média das notas efetivas dos alunos ativos."""
    valores: dict[tuple[int, int], list[float | None]] = defaultdict(list)
    for m in base.alunos_da_turma(turma_id):
        for disc in base.disciplinas_da_turma(turma_id):
            for lc in base.lancamentos_de(turma_id, m.aluno_id, disc.id):
                valores[(disc.id, lc.periodo)].append(lc.nota_efetiva)
    return {chave: media(v) for chave, v in valores.items()}
