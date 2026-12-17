"""Respeito ao servidor do SIGE: pausa mínima entre requisições e retry com backoff."""

from __future__ import annotations

import asyncio
import random
import time
from collections.abc import Awaitable, Callable
from typing import TypeVar

T = TypeVar("T")

Dormir = Callable[[float], Awaitable[None]]


class LimitadorRequisicoes:
    """Garante um intervalo mínimo entre requisições consecutivas (mesmo concorrentes)."""

    def __init__(
        self,
        intervalo_s: float,
        *,
        relogio: Callable[[], float] = time.monotonic,
        dormir: Dormir = asyncio.sleep,
    ) -> None:
        self._intervalo = max(0.0, intervalo_s)
        self._relogio = relogio
        self._dormir = dormir
        self._ultimo: float | None = None
        self._lock = asyncio.Lock()

    async def aguardar(self) -> None:
        async with self._lock:
            espera = 0.0
            if self._ultimo is not None:
                espera = self._ultimo + self._intervalo - self._relogio()
            # sleep(0) mesmo sem espera: devolve o controle ao loop (SSE, cancelamento).
            await self._dormir(max(0.0, espera))
            self._ultimo = self._relogio()


async def com_retry(
    operacao: Callable[[], Awaitable[T]],
    *,
    tentativas: int,
    backoff_base_s: float,
    retentavel: Callable[[BaseException], bool],
    backoff_max_s: float = 60.0,
    dormir: Dormir = asyncio.sleep,
    aleatorio: Callable[[], float] = random.random,
    ao_retentar: Callable[[int, BaseException, float], Awaitable[None]] | None = None,
) -> T:
    """Executa `operacao` com até `tentativas` tentativas e backoff exponencial com jitter.

    Espera antes da tentativa n+1: min(max, base * 2^(n-1)) * U(0,5; 1,0).
    """
    if tentativas < 1:
        raise ValueError("tentativas deve ser >= 1")
    for tentativa in range(1, tentativas + 1):
        try:
            return await operacao()
        except Exception as exc:
            if tentativa >= tentativas or not retentavel(exc):
                raise
            espera = min(backoff_max_s, backoff_base_s * 2 ** (tentativa - 1))
            espera *= 0.5 + aleatorio() / 2
            if ao_retentar is not None:
                await ao_retentar(tentativa, exc, espera)
            await dormir(espera)
    raise RuntimeError("inalcançável")  # pragma: no cover
