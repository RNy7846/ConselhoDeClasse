from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from analytics import Semaforo
from app.models.enums import (
    EficaciaEncaminhamento,
    StatusConselho,
    StatusEncaminhamento,
    TipoEncaminhamento,
)
from app.schemas.painel import (
    AlertaQuedaOut,
    ItemRef,
    KpisOut,
    ParametrosOut,
    PeriodoRef,
    ResumoAlunoOut,
)

TextoLongo = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)]
Descricao = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=5_000)]
NomeResponsavel = Annotated[str, StringConstraints(strip_whitespace=True, max_length=150)]
OrdemPauta = Literal["risco", "chamada", "nome"]


class ConselhoCreate(BaseModel):
    turma_id: int = Field(gt=0)
    periodo_id: int = Field(gt=0)
    data_reuniao: date | None = None
    observacoes_gerais: TextoLongo | None = None


class ConselhoUpdate(BaseModel):
    data_reuniao: date | None = None
    status: StatusConselho | None = None
    observacoes_gerais: TextoLongo | None = None


class ConselhoOut(BaseModel):
    id: int
    turma: ItemRef
    periodo: PeriodoRef
    ano_letivo: int
    data_reuniao: date | None
    status: StatusConselho
    observacoes_gerais: str | None
    snapshot_id: int | None
    criado_por_nome: str | None
    created_at: datetime
    updated_at: datetime
    total_encaminhamentos: int
    encaminhamentos_pendentes: int


class EncaminhamentoIn(BaseModel):
    aluno_id: int = Field(gt=0)
    tipo: TipoEncaminhamento
    descricao: Descricao
    responsavel_nome: NomeResponsavel | None = None
    responsavel_id: int | None = Field(default=None, gt=0)
    prazo: date | None = None
    status: StatusEncaminhamento = StatusEncaminhamento.PENDENTE


class EncaminhamentoUpdate(BaseModel):
    tipo: TipoEncaminhamento | None = None
    descricao: Descricao | None = None
    responsavel_nome: NomeResponsavel | None = None
    responsavel_id: int | None = Field(default=None, gt=0)
    prazo: date | None = None
    status: StatusEncaminhamento | None = None
    eficacia: EficaciaEncaminhamento | None = None
    avaliacao_resultado: TextoLongo | None = None


class EncaminhamentoOut(BaseModel):
    id: int
    conselho_id: int
    aluno_id: int
    aluno_nome: str
    tipo: TipoEncaminhamento
    descricao: str
    responsavel_nome: str | None
    responsavel_id: int | None
    prazo: date | None
    status: StatusEncaminhamento
    eficacia: EficaciaEncaminhamento
    avaliacao_resultado: str | None
    criado_por_nome: str | None
    created_at: datetime
    updated_at: datetime


class EncaminhamentoListaOut(EncaminhamentoOut):
    turma_id: int
    turma_nome: str
    periodo_nome: str
    ano_letivo: int
    conselho_status: StatusConselho
    vencido: bool


class ConselhoDetalheOut(ConselhoOut):
    encaminhamentos: list[EncaminhamentoOut]


class MemoriaAlunoOut(BaseModel):
    aluno_id: int
    nome: str
    encaminhamentos: list[EncaminhamentoOut]
    antes: ResumoAlunoOut | None
    agora: ResumoAlunoOut | None
    variacao_media: float | None
    variacao_frequencia: float | None


class MemoriaOut(BaseModel):
    conselho_anterior: ConselhoOut | None
    alunos: list[MemoriaAlunoOut]
    por_status: dict[StatusEncaminhamento, int]
    por_eficacia: dict[EficaciaEncaminhamento, int]


class DisciplinaPautaOut(BaseModel):
    disciplina_id: int
    nome: str
    media: float | None
    frequencia: float | None
    faltas_restantes: int | None
    semaforo: Semaforo
    motivos: list[str]


class ItemPautaOut(BaseModel):
    posicao: int
    aluno_id: int
    nome: str
    numero_chamada: int | None
    matricula_sige: str
    resumo: ResumoAlunoOut
    disciplinas: list[DisciplinaPautaOut]
    quedas: list[AlertaQuedaOut]
    encaminhamentos: list[EncaminhamentoOut]
    memoria: MemoriaAlunoOut | None


class PautaOut(BaseModel):
    conselho: ConselhoOut
    parametros: ParametrosOut
    periodo_referencia: int
    base_dados: Literal["atual", "congelada"]
    ordem: OrdemPauta
    kpis: KpisOut
    itens: list[ItemPautaOut]
