from __future__ import annotations

from datetime import date

from pydantic import BaseModel, ConfigDict


class CursoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo_sige: str | None
    nome: str


class PeriodoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ano_letivo: int
    ordem: int
    nome: str
    codigo_sige: str | None
    data_inicio: date | None
    data_fim: date | None
    encerrado: bool


class TurmaOut(BaseModel):
    id: int
    codigo_sige: str
    ano_letivo: int
    nome: str
    serie: str | None
    turno: str | None
    curso_id: int | None
    curso_nome: str | None
    ativa: bool


class DisciplinaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo_sige: str
    nome: str
    area_conhecimento: str | None
