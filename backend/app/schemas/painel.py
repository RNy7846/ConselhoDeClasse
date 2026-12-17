"""Respostas do painel analítico (visão geral, turma, ficha do aluno e simulador)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from analytics import Quadrante, Semaforo, SituacaoSimulacao
from app.models.enums import SituacaoMatricula

Recorte = Literal["acumulado", "periodo"]


class ItemRef(BaseModel):
    id: int
    nome: str


class PeriodoRef(BaseModel):
    id: int
    ordem: int
    nome: str
    encerrado: bool


class ParametrosOut(BaseModel):
    media_minima: float
    frequencia_minima: float
    frequencia_alerta: float
    margem_limitrofe: float
    queda_brusca_limiar: float
    salto_faltas_pp: float
    media_minima_final: float
    peso_media_anual: float
    numero_periodos: int


class ResumoDisciplinaOut(BaseModel):
    media: float | None
    notas_lancadas: int
    faltas: int
    aulas_dadas: int
    frequencia: float | None
    limite_faltas: int | None
    faltas_restantes: int | None
    faltas_projetadas: int | None
    semaforo: Semaforo
    motivos: list[str]


class ResumoAlunoOut(BaseModel):
    media_geral: float | None
    frequencia_geral: float | None
    semaforo: Semaforo
    disciplinas_vermelho: int
    disciplinas_amarelo: int
    disciplinas_abaixo_media: int
    disciplinas_risco_falta: int
    quadrante: Quadrante | None
    motivos: list[str]


class AlertaQuedaOut(BaseModel):
    aluno_id: int
    aluno_nome: str
    turma_id: int
    turma_nome: str
    disciplina_id: int
    disciplina_nome: str
    tipo: Literal["nota", "faltas"]
    periodo: int
    referencia: float
    atual: float
    variacao: float
    descricao: str


class KpisOut(BaseModel):
    alunos: int
    vermelho: int
    amarelo: int
    verde: int
    sem_dados: int
    media_geral: float | None
    frequencia_geral: float | None
    percentual_medias_abaixo: float | None
    alunos_com_queda: int
    alertas_queda: int
    notas_pendentes: int


class CelulaMapaOut(BaseModel):
    turma_id: int
    disciplina_id: int
    media: float | None
    alunos_avaliados: int
    abaixo_media: int
    percentual_abaixo: float | None
    frequencia_media: float | None


class MapaCalorOut(BaseModel):
    turmas: list[ItemRef]
    disciplinas: list[ItemRef]
    celulas: list[CelulaMapaOut]


class TurmaResumoOut(BaseModel):
    turma_id: int
    nome: str
    curso_nome: str | None
    alunos: int
    vermelho: int
    amarelo: int
    verde: int
    sem_dados: int
    media_geral: float | None
    frequencia_geral: float | None


class AlunoPrioritarioOut(BaseModel):
    aluno_id: int
    nome: str
    turma_id: int
    turma_nome: str
    semaforo: Semaforo
    media_geral: float | None
    frequencia_geral: float | None
    disciplinas_vermelho: int
    motivos: list[str]
    quedas: list[str]


class VisaoGeralOut(BaseModel):
    ano_letivo: int
    periodos: list[PeriodoRef]
    periodo_referencia: int | None
    recorte: Recorte
    parametros: ParametrosOut
    kpis: KpisOut
    mapa_calor: MapaCalorOut
    turmas: list[TurmaResumoOut]
    alunos_prioritarios: list[AlunoPrioritarioOut]
    quedas: list[AlertaQuedaOut]


class DisciplinaInfoOut(BaseModel):
    id: int
    nome: str
    professor_nome: str | None
    carga_horaria_anual: int | None


class DisciplinaCurtaOut(BaseModel):
    disciplina_id: int
    media: float | None
    frequencia: float | None
    faltas_restantes: int | None
    semaforo: Semaforo


class AlunoLinhaOut(BaseModel):
    aluno_id: int
    nome: str
    numero_chamada: int | None
    matricula_sige: str
    resumo: ResumoAlunoOut
    quedas: int
    disciplinas: list[DisciplinaCurtaOut]


class AlunoInativoOut(BaseModel):
    aluno_id: int
    nome: str
    situacao: SituacaoMatricula


class PontoDispersaoOut(BaseModel):
    aluno_id: int
    nome: str
    media: float
    frequencia: float
    quadrante: Quadrante


class DisciplinaCriticaOut(BaseModel):
    disciplina_id: int
    nome: str
    professor_nome: str | None
    media: float | None
    percentual_abaixo: float | None
    abaixo_media: int
    alunos_avaliados: int
    frequencia_media: float | None
    alunos_vermelho: int


class TurmaInfoOut(BaseModel):
    id: int
    nome: str
    ano_letivo: int
    serie: str | None
    turno: str | None
    curso_nome: str | None


class PainelTurmaOut(BaseModel):
    turma: TurmaInfoOut
    periodos: list[PeriodoRef]
    periodo_referencia: int | None
    recorte: Recorte
    disciplina_filtro: int | None
    parametros: ParametrosOut
    kpis: KpisOut
    disciplinas: list[DisciplinaInfoOut]
    alunos: list[AlunoLinhaOut]
    alunos_inativos: list[AlunoInativoOut]
    dispersao: list[PontoDispersaoOut]
    quadrantes: dict[Quadrante, int]
    disciplinas_criticas: list[DisciplinaCriticaOut]
    quedas: list[AlertaQuedaOut]


class NotaSimuladaOut(BaseModel):
    periodo: int
    nota: float
    hipotetica: bool


class SimulacaoOut(BaseModel):
    notas_consideradas: list[NotaSimuladaOut]
    periodos_restantes: list[int]
    media_atual: float | None
    nota_necessaria_restantes: float | None
    media_projetada: float | None
    nota_necessaria_final: float | None
    situacao: SituacaoSimulacao
    mensagem: str
    detalhes: list[str]


class LancamentoOut(BaseModel):
    periodo: int
    periodo_nome: str
    nota: float | None
    nota_recuperacao: float | None
    nota_efetiva: float | None
    faltas: int
    aulas_dadas: int | None
    aulas_previstas: int | None
    frequencia: float | None
    media_turma: float | None


class DisciplinaFichaOut(BaseModel):
    disciplina_id: int
    nome: str
    professor_nome: str | None
    carga_horaria_anual: int | None
    resumo: ResumoDisciplinaOut
    lancamentos: list[LancamentoOut]
    quedas: list[AlertaQuedaOut]
    simulacao: SimulacaoOut


class EvolucaoOut(BaseModel):
    periodo: int
    periodo_nome: str
    media_aluno: float | None
    media_turma: float | None
    frequencia_aluno: float | None


class AlunoInfoOut(BaseModel):
    id: int
    nome: str
    nome_civil: str
    nome_social: str | None
    matricula_sige: str
    responsavel_nome: str | None  # só para gestão e coordenação (minimização LGPD)


class TurmaDoAlunoOut(BaseModel):
    turma_id: int
    nome: str
    situacao: SituacaoMatricula


class EncaminhamentoHistoricoOut(BaseModel):
    id: int
    conselho_id: int
    turma_nome: str
    periodo_nome: str
    tipo: str
    descricao: str
    responsavel_nome: str | None
    prazo: str | None
    status: str
    eficacia: str


class FichaAlunoOut(BaseModel):
    aluno: AlunoInfoOut
    turma: TurmaInfoOut
    numero_chamada: int | None
    situacao: SituacaoMatricula
    outras_turmas: list[TurmaDoAlunoOut]
    periodos: list[PeriodoRef]
    periodo_referencia: int | None
    parametros: ParametrosOut
    resumo: ResumoAlunoOut
    disciplinas: list[DisciplinaFichaOut]
    evolucao: list[EvolucaoOut]
    quedas: list[AlertaQuedaOut]
    encaminhamentos: list[EncaminhamentoHistoricoOut]


class SimuladorIn(BaseModel):
    aluno_id: int = Field(gt=0)
    turma_id: int = Field(gt=0)
    disciplina_id: int = Field(gt=0)
    notas_hipoteticas: dict[int, float] = Field(default_factory=dict, max_length=6)

    @field_validator("notas_hipoteticas")
    @classmethod
    def _validar_hipoteses(cls, valor: dict[int, float]) -> dict[int, float]:
        for periodo, nota in valor.items():
            if not 1 <= periodo <= 6:
                raise ValueError("Períodos hipotéticos devem estar entre 1 e 6.")
            if not 0 <= nota <= 10:
                raise ValueError("Notas hipotéticas devem estar entre 0 e 10.")
        return valor
