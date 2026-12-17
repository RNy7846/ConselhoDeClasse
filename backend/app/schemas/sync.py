from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, model_validator

from app.models.enums import ModoColetor, StatusSync, TipoSync


class CredenciaisSigeIn(BaseModel):
    """Credenciais do SIGE: usadas só em memória durante o login do coletor."""

    model_config = ConfigDict(hide_input_in_errors=True)

    usuario: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    senha: Annotated[SecretStr, Field(min_length=1, max_length=256)]


class SyncIn(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    tipo: TipoSync = TipoSync.COMPLETA
    ano_letivo: int | None = Field(default=None, ge=2000, le=2100)
    periodos: list[Annotated[int, Field(ge=1, le=6)]] | None = Field(default=None, max_length=6)
    turmas: (
        list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]]
        | None
    ) = Field(default=None, max_length=300)
    credenciais: CredenciaisSigeIn

    @model_validator(mode="after")
    def _coerencia(self) -> SyncIn:
        if self.tipo is TipoSync.INCREMENTAL and not (self.periodos or self.turmas):
            raise ValueError("A sincronização incremental exige ao menos um período ou uma turma.")
        if self.tipo is TipoSync.COMPLETA and (self.periodos or self.turmas):
            raise ValueError("A sincronização completa não aceita filtros: use a incremental.")
        return self


class SyncJobOut(BaseModel):
    id: uuid.UUID
    tipo: TipoSync
    status: StatusSync
    modo_coletor: ModoColetor
    filtros: dict[str, Any]
    progresso: float
    etapa_atual: str | None
    mensagem_erro: str | None
    estatisticas: dict[str, Any] | None
    solicitado_por_nome: str | None
    created_at: datetime
    iniciado_em: datetime | None
    finalizado_em: datetime | None
    posicao_fila: int | None = None


class SyncStatusOut(BaseModel):
    modo_coletor: ModoColetor
    em_execucao: SyncJobOut | None
    na_fila: list[SyncJobOut]
    ultima_concluida: SyncJobOut | None
