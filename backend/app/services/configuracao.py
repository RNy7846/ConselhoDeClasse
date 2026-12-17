"""Parâmetros institucionais efetivos: banco (painel Admin) com fallback para o .env."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.enums import RegimeLetivo
from app.models.settings import ConfiguracaoInstitucional


@dataclass(frozen=True)
class ParametrosInstitucionais:
    nome_instituicao: str | None
    sige_base_url: str | None
    regime_letivo: RegimeLetivo
    numero_periodos: int
    ano_letivo_atual: int
    media_minima: float
    frequencia_minima: float
    frequencia_alerta: float
    queda_brusca_limiar: float
    salto_faltas_pp: float
    media_minima_final: float
    peso_media_anual: float
    persistida: bool
    atualizado_em: datetime | None


def url_sige_configurada(url: str | None) -> str | None:
    """Ignora vazio e o marcador "[URL_DO_SIGE]" do .env.example."""
    if url is None:
        return None
    url = url.strip()
    return url if url and not url.startswith("[") else None


async def obter_parametros(session: AsyncSession, settings: Settings) -> ParametrosInstitucionais:
    cfg = await session.get(ConfiguracaoInstitucional, 1)
    if cfg is not None:
        return ParametrosInstitucionais(
            nome_instituicao=cfg.nome_instituicao,
            sige_base_url=cfg.sige_base_url,
            regime_letivo=cfg.regime_letivo,
            numero_periodos=cfg.numero_periodos,
            ano_letivo_atual=cfg.ano_letivo_atual,
            media_minima=cfg.media_minima,
            frequencia_minima=cfg.frequencia_minima,
            frequencia_alerta=cfg.frequencia_alerta,
            queda_brusca_limiar=cfg.queda_brusca_limiar,
            salto_faltas_pp=cfg.salto_faltas_pp,
            media_minima_final=cfg.media_minima_final,
            peso_media_anual=cfg.peso_media_anual,
            persistida=True,
            atualizado_em=cfg.updated_at,
        )
    return ParametrosInstitucionais(
        nome_instituicao=settings.nome_instituicao.strip() or None,
        sige_base_url=url_sige_configurada(settings.sige_base_url),
        regime_letivo=RegimeLetivo(settings.regime_letivo),
        numero_periodos=settings.numero_periodos,
        ano_letivo_atual=settings.ano_letivo_atual,
        media_minima=settings.media_minima,
        frequencia_minima=settings.frequencia_minima,
        frequencia_alerta=settings.frequencia_alerta,
        queda_brusca_limiar=settings.queda_brusca_limiar,
        salto_faltas_pp=settings.salto_faltas_pp,
        media_minima_final=settings.media_minima_final,
        peso_media_anual=settings.peso_media_anual,
        persistida=False,
        atualizado_em=None,
    )
