"""Tipos de coluna portáveis entre SQLite e PostgreSQL."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import DateTime, Numeric
from sqlalchemy import Enum as SAEnum
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Datetime sempre *aware* em UTC.

    O SQLite não guarda fuso horário: gravamos em UTC "ingênuo" e reanexamos o UTC na
    leitura. No PostgreSQL usamos `TIMESTAMP WITH TIME ZONE` normalmente.
    """

    impl = DateTime
    cache_ok = True

    def __init__(self) -> None:
        super().__init__(timezone=True)

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("UTCDateTime exige datetime com fuso horário (use utcnow()).")
        value = value.astimezone(UTC)
        return value.replace(tzinfo=None) if dialect.name == "sqlite" else value

    def process_result_value(self, value: Any, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if not isinstance(value, datetime):
            raise TypeError(f"Valor de data inesperado vindo do banco: {type(value).__name__}")
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


def Nota() -> Numeric[float]:
    """Nota na escala 0,00–10,00 (devolvida como float)."""
    return Numeric(4, 2, asdecimal=False)


def Percentual() -> Numeric[float]:
    """Percentual 0,00–100,00 (devolvido como float)."""
    return Numeric(5, 2, asdecimal=False)


def enum_coluna(enum_cls: type[StrEnum], nome: str, *, com_constraint: bool = True) -> SAEnum:
    """Enum armazenado como VARCHAR (portável) guardando o *valor* do StrEnum.

    `com_constraint=True` cria CHECK no banco; desligue para colunas de log que podem
    ganhar novos valores sem migração (ex.: ações de auditoria).
    """
    return SAEnum(
        enum_cls,
        name=nome,
        native_enum=False,
        create_constraint=com_constraint,
        length=40,
        validate_strings=True,
        values_callable=lambda e: [m.value for m in e],
    )
