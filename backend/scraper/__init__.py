"""Coletores do portal SIGE (desacoplados do banco e da API).

Escolha do coletor: variável SIGE_COLLECTOR_MODE = "mock" | "playwright".
"""

from __future__ import annotations

from scraper.base import AoProgredir, BaseSigeCollector, ConfigColetor
from scraper.errors import ErroConfiguracaoColetor

MODOS = ("mock", "playwright")


def criar_coletor(modo: str, config: ConfigColetor) -> BaseSigeCollector:
    if modo == "mock":
        from scraper.mock import MockSigeCollector

        return MockSigeCollector(config)
    if modo == "playwright":
        from scraper.playwright_collector import PlaywrightSigeCollector

        return PlaywrightSigeCollector(config)
    raise ErroConfiguracaoColetor(f"Modo de coletor desconhecido: {modo!r} (use {MODOS}).")


__all__ = ["AoProgredir", "BaseSigeCollector", "ConfigColetor", "criar_coletor"]
