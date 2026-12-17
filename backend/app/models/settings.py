"""Parâmetros institucionais editáveis no painel Admin (registro único, id = 1)."""

from __future__ import annotations

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.db.types import Nota, Percentual, enum_coluna
from app.models.enums import RegimeLetivo


class ConfiguracaoInstitucional(TimestampMixin, Base):
    __tablename__ = "configuracao_institucional"
    __table_args__ = (
        CheckConstraint("id = 1", name="registro_unico"),
        CheckConstraint("numero_periodos >= 1 AND numero_periodos <= 6", name="periodos_validos"),
        CheckConstraint("ano_letivo_atual >= 2000 AND ano_letivo_atual <= 2100", name="ano_valido"),
        CheckConstraint("media_minima >= 0 AND media_minima <= 10", name="media_valida"),
        CheckConstraint(
            "media_minima_final >= 0 AND media_minima_final <= 10", name="media_final_valida"
        ),
        CheckConstraint(
            "frequencia_minima > 0 AND frequencia_minima <= 100", name="frequencia_valida"
        ),
        CheckConstraint(
            "frequencia_alerta >= frequencia_minima AND frequencia_alerta <= 100",
            name="frequencia_alerta_valida",
        ),
        CheckConstraint(
            "queda_brusca_limiar > 0 AND queda_brusca_limiar <= 10", name="queda_valida"
        ),
        CheckConstraint("salto_faltas_pp > 0 AND salto_faltas_pp <= 100", name="salto_valido"),
        CheckConstraint("peso_media_anual > 0 AND peso_media_anual < 1", name="peso_valido"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, default=1, autoincrement=False)
    sige_base_url: Mapped[str | None] = mapped_column(String(500))
    # Nome no timbre dos documentos exportados (dossiê, ficha individual, convocação).
    nome_instituicao: Mapped[str | None] = mapped_column(String(200))
    regime_letivo: Mapped[RegimeLetivo] = mapped_column(enum_coluna(RegimeLetivo, "regime_letivo"))
    numero_periodos: Mapped[int]
    ano_letivo_atual: Mapped[int]
    media_minima: Mapped[float] = mapped_column(Nota())
    frequencia_minima: Mapped[float] = mapped_column(Percentual())
    frequencia_alerta: Mapped[float] = mapped_column(Percentual())
    queda_brusca_limiar: Mapped[float] = mapped_column(Nota())
    salto_faltas_pp: Mapped[float] = mapped_column(Percentual())
    media_minima_final: Mapped[float] = mapped_column(Nota())
    peso_media_anual: Mapped[float] = mapped_column(Numeric(3, 2, asdecimal=False))
    atualizado_por_id: Mapped[int | None] = mapped_column(
        ForeignKey("usuarios.id", ondelete="SET NULL")
    )
