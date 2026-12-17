from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.enums import RegimeLetivo

PERIODOS_POR_REGIME = {
    RegimeLetivo.BIMESTRAL: 4,
    RegimeLetivo.TRIMESTRAL: 3,
    RegimeLetivo.SEMESTRAL: 2,
}


class ConfiguracaoBase(BaseModel):
    nome_instituicao: str | None = Field(default=None, max_length=200)
    sige_base_url: str | None = Field(default=None, max_length=500)
    regime_letivo: RegimeLetivo
    numero_periodos: int = Field(ge=1, le=6)
    ano_letivo_atual: int = Field(ge=2000, le=2100)
    media_minima: float = Field(ge=0, le=10)
    frequencia_minima: float = Field(gt=0, le=100)
    frequencia_alerta: float = Field(gt=0, le=100)
    queda_brusca_limiar: float = Field(gt=0, le=10)
    salto_faltas_pp: float = Field(gt=0, le=100)
    media_minima_final: float = Field(ge=0, le=10)
    peso_media_anual: float = Field(gt=0, lt=1)


class ConfiguracaoIn(ConfiguracaoBase):
    @field_validator("nome_instituicao")
    @classmethod
    def _nome(cls, valor: str | None) -> str | None:
        valor = " ".join((valor or "").split())
        return valor or None

    @field_validator("sige_base_url")
    @classmethod
    def _url(cls, valor: str | None) -> str | None:
        if valor is None or not valor.strip():
            return None
        valor = valor.strip()
        if not valor.startswith(("http://", "https://")) or " " in valor:
            raise ValueError("Informe a URL completa do SIGE (começando com https://).")
        return valor.rstrip("/")

    @model_validator(mode="after")
    def _coerencia(self) -> ConfiguracaoIn:
        if self.frequencia_alerta < self.frequencia_minima:
            raise ValueError(
                "O limiar de alerta de frequência deve ser maior ou igual à frequência mínima."
            )
        esperado = PERIODOS_POR_REGIME[self.regime_letivo]
        if self.numero_periodos != esperado:
            raise ValueError(
                f"O regime {self.regime_letivo.value} tem {esperado} períodos letivos."
            )
        return self


class ConfiguracaoOut(ConfiguracaoBase):
    persistida: bool
    atualizado_em: datetime | None
