"""Entradas das exportações que recebem dados além dos filtros (carta de convocação)."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Linha = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]


class ConvocacaoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    turma_id: int | None = Field(default=None, gt=0)
    data: date
    horario: Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
    local: Linha
    assinatura: Linha
    cargo: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    mensagem: Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)] | None = None
    incluir_pontos: bool = True

    @field_validator("data")
    @classmethod
    def _data_futura(cls, valor: date) -> date:
        if valor < date.today():
            raise ValueError("A data da reunião não pode estar no passado.")
        return valor

    @field_validator("mensagem")
    @classmethod
    def _mensagem(cls, valor: str | None) -> str | None:
        return valor or None
