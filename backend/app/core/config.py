"""Configuração central da aplicação (lida de variáveis de ambiente / `backend/.env`).

Os parâmetros institucionais aqui definidos são apenas *valores iniciais*: após o seed,
a fonte de verdade passa a ser a tabela `configuracao_institucional`, editável no painel
Admin.
"""

from __future__ import annotations

import logging
import secrets
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, PrivateAttr, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url

BACKEND_DIR = Path(__file__).resolve().parents[2]

logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- Aplicação ---
    app_name: str = "SIGE Conselho"
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"

    # --- Banco ---
    database_url: str = "sqlite+aiosqlite:///./data/sige_conselho.db"
    db_echo: bool = False

    # --- JWT ---
    jwt_secret_key: SecretStr | None = None
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    access_token_expire_minutes: int = Field(default=480, ge=5, le=1440)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # --- Coletor SIGE ---
    sige_base_url: str = ""
    nome_instituicao: str = ""
    sige_collector_mode: Literal["mock", "playwright"] = "mock"
    sige_request_delay_seconds: float = Field(default=1.0, ge=0, le=60)
    sige_max_retries: int = Field(default=3, ge=0, le=10)
    sige_backoff_base_seconds: float = Field(default=2.0, ge=0.1, le=60)
    sige_timeout_seconds: float = Field(default=30.0, ge=5, le=300)
    sige_headless: bool = True
    mock_seed: int = 42
    mock_delay_seconds: float = Field(default=0.1, ge=0, le=5)
    sync_max_fila: int = Field(default=3, ge=0, le=20)

    # --- Proteção contra força bruta no login ---
    login_max_tentativas: int = Field(default=5, ge=1, le=100)
    login_bloqueio_minutos: int = Field(default=15, ge=1, le=1440)

    # --- Parâmetros institucionais (valores iniciais) ---
    regime_letivo: Literal["bimestral", "trimestral", "semestral"] = "bimestral"
    numero_periodos: int = Field(default=4, ge=1, le=6)
    ano_letivo_atual: int = Field(default_factory=lambda: date.today().year, ge=2000, le=2100)
    media_minima: float = Field(default=6.0, ge=0, le=10)
    frequencia_minima: float = Field(default=75.0, gt=0, le=100)
    frequencia_alerta: float = Field(default=80.0, gt=0, le=100)
    queda_brusca_limiar: float = Field(default=2.0, gt=0, le=10)
    salto_faltas_pp: float = Field(default=15.0, gt=0, le=100)
    media_minima_final: float = Field(default=5.0, ge=0, le=10)
    peso_media_anual: float = Field(default=0.6, gt=0, lt=1)

    # --- Seed do administrador ---
    seed_admin_email: str = "admin@escola.local"
    seed_admin_nome: str = "Administrador"
    seed_admin_password: SecretStr | None = None

    _ephemeral_jwt_secret: str | None = PrivateAttr(default=None)

    @model_validator(mode="after")
    def _validar_coerencia(self) -> Settings:
        if self.frequencia_alerta < self.frequencia_minima:
            raise ValueError("FREQUENCIA_ALERTA deve ser maior ou igual a FREQUENCIA_MINIMA.")
        if self.environment == "production":
            secret = self.jwt_secret_key.get_secret_value() if self.jwt_secret_key else ""
            if len(secret) < 32:
                raise ValueError(
                    "Em produção, JWT_SECRET_KEY é obrigatório e deve ter ao menos 32 caracteres."
                )
        return self

    # ------------------------------------------------------------------ helpers
    @property
    def database_url_resolved(self) -> URL:
        """URL do banco com caminhos SQLite relativos resolvidos a partir de `backend/`."""
        url = make_url(self.database_url)
        if url.get_backend_name() == "sqlite" and url.database not in (None, "", ":memory:"):
            db_path = Path(url.database)
            if not db_path.is_absolute():
                url = url.set(database=str((BACKEND_DIR / db_path).resolve()))
        return url

    @property
    def jwt_secret(self) -> str:
        """Segredo JWT. Em desenvolvimento/teste, gera uma chave efêmera se ausente."""
        if self.jwt_secret_key and self.jwt_secret_key.get_secret_value():
            return self.jwt_secret_key.get_secret_value()
        if self._ephemeral_jwt_secret is None:
            logger.warning(
                "JWT_SECRET_KEY não definido: usando chave efêmera (tokens expiram ao reiniciar)."
            )
            self._ephemeral_jwt_secret = secrets.token_urlsafe(48)
        return self._ephemeral_jwt_secret

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
