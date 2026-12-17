"""Limitação de tentativas de login (proteção contra força bruta), em memória."""

from __future__ import annotations

import math
import time
from collections import deque
from collections.abc import Callable, Iterable


class LimitadorTentativas:
    """Janela deslizante: bloqueia a chave após `max_falhas` falhas em `janela_s` segundos."""

    def __init__(
        self, max_falhas: int, janela_s: float, *, relogio: Callable[[], float] = time.monotonic
    ) -> None:
        self._max = max_falhas
        self._janela = janela_s
        self._relogio = relogio
        self._falhas: dict[str, deque[float]] = {}

    def _expurgar(self, chave: str, agora: float) -> deque[float] | None:
        fila = self._falhas.get(chave)
        if fila is None:
            return None
        while fila and fila[0] <= agora - self._janela:
            fila.popleft()
        if not fila:
            del self._falhas[chave]
            return None
        return fila

    def segundos_bloqueado(self, chaves: Iterable[str]) -> int:
        agora = self._relogio()
        bloqueio = 0
        for chave in chaves:
            fila = self._expurgar(chave, agora)
            if fila is not None and len(fila) >= self._max:
                bloqueio = max(bloqueio, math.ceil(fila[0] + self._janela - agora))
        return bloqueio

    def registrar_falha(self, chaves: Iterable[str]) -> None:
        agora = self._relogio()
        for chave in chaves:
            self._expurgar(chave, agora)
            self._falhas.setdefault(chave, deque()).append(agora)

    def limpar(self, chaves: Iterable[str]) -> None:
        for chave in chaves:
            self._falhas.pop(chave, None)


class LimitadorLogin:
    """Limite por e-mail e, mais folgado, por IP (escolas costumam compartilhar um IP)."""

    def __init__(
        self,
        max_por_email: int,
        janela_s: float,
        *,
        max_por_ip: int | None = None,
        relogio: Callable[[], float] = time.monotonic,
    ) -> None:
        self._email = LimitadorTentativas(max_por_email, janela_s, relogio=relogio)
        self._ip = LimitadorTentativas(max_por_ip or max_por_email * 6, janela_s, relogio=relogio)

    def segundos_bloqueado(self, email: str, ip: str | None) -> int:
        return max(
            self._email.segundos_bloqueado([email]),
            self._ip.segundos_bloqueado([ip]) if ip else 0,
        )

    def registrar_falha(self, email: str, ip: str | None) -> None:
        self._email.registrar_falha([email])
        if ip:
            self._ip.registrar_falha([ip])

    def registrar_sucesso(self, email: str) -> None:
        self._email.limpar([email])
