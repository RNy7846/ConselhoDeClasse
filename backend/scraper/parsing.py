"""Conversão tolerante de valores vindos do portal (JSON ou texto de tabela HTML)."""

from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime
from typing import Any

from scraper.errors import ErroColetor

_VAZIOS = {"", "-", "--", "—", "n/a", "na", "null", "none", "nd", "s/n"}
_VERDADEIROS = {"true", "sim", "s", "1", "yes", "y", "encerrado", "fechado"}
_FALSOS = {"false", "nao", "não", "n", "0", "no", "aberto"}


def texto(valor: Any) -> str | None:
    if valor is None:
        return None
    s = " ".join(str(valor).split())
    return None if s.lower() in _VAZIOS else s


def obrigatorio(valor: Any, campo: str, recurso: str) -> str:
    s = texto(valor)
    if s is None:
        raise ErroColetor(
            f"O campo obrigatório '{campo}' veio vazio em '{recurso}'. "
            "Revise o mapeamento em scraper/selectors.py."
        )
    return s


def numero_br(valor: Any) -> float | None:
    """Aceita 7.5, "7,5", "7,50 (R)", "1.234,5"; vazio/traço ⇒ None."""
    if valor is None or isinstance(valor, bool):
        return None
    if isinstance(valor, int | float):
        return float(valor)
    s = texto(valor)
    if s is None:
        return None
    s = re.sub(r"[^\d,.\-]", "", s)
    # "1.234,5" -> "1234.5"; "7,5" -> "7.5"
    s = s.replace(".", "").replace(",", ".") if "," in s and "." in s else s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def inteiro(valor: Any) -> int | None:
    """Aceita 3, 3.0, "3", "3º Bimestre"; vazio ⇒ None."""
    if valor is None or isinstance(valor, bool):
        return None
    if isinstance(valor, int):
        return valor
    if isinstance(valor, float):
        return round(valor)
    s = texto(valor)
    if s is None:
        return None
    m = re.search(r"-?\d+", s)
    return int(m.group()) if m else None


def data(valor: Any) -> date | None:
    """Aceita ISO (2026-02-02, com ou sem hora) e formato brasileiro (02/02/2026)."""
    s = texto(valor)
    if s is None:
        return None
    for formato, tamanho in (("%Y-%m-%d", 10), ("%d/%m/%Y", 10)):
        try:
            return datetime.strptime(s[:tamanho], formato).date()
        except ValueError:
            continue
    return None


def booleano(valor: Any) -> bool | None:
    if isinstance(valor, bool):
        return valor
    s = texto(valor)
    if s is None:
        return None
    s = s.lower()
    if s in _VERDADEIROS:
        return True
    if s in _FALSOS:
        return False
    return None


def sem_acentos(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)
    ).lower()


def extrair_caminho(obj: Any, caminho: str) -> Any:
    """Navega em dicts/listas por um caminho com pontos: "curso.nome", "itens.0.id"."""
    if not caminho:
        return obj
    atual = obj
    for parte in caminho.split("."):
        if isinstance(atual, dict):
            atual = atual.get(parte)
        elif isinstance(atual, list) and parte.lstrip("-").isdigit():
            indice = int(parte)
            atual = atual[indice] if -len(atual) <= indice < len(atual) else None
        else:
            return None
        if atual is None:
            return None
    return atual
