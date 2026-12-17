"""Canal de eventos de uma sincronização (alimenta o SSE).

Mantém um histórico limitado para que quem se conectar depois (ou reconectar com
`Last-Event-ID`) receba os eventos anteriores antes dos novos.
"""

from __future__ import annotations

import asyncio
import json
from collections import deque
from collections.abc import AsyncIterator
from typing import Any

from app.db.types import utcnow

Evento = dict[str, Any]
_FIM: Evento = {"__fim__": True}


class CanalEventos:
    def __init__(self, limite_historico: int = 1000) -> None:
        self._historico: deque[Evento] = deque(maxlen=limite_historico)
        self._assinantes: set[asyncio.Queue[Evento]] = set()
        self._seq = 0
        self._encerrado = False

    @property
    def encerrado(self) -> bool:
        return self._encerrado

    @property
    def historico(self) -> list[Evento]:
        return list(self._historico)

    def publicar(self, evento: Evento) -> Evento:
        if self._encerrado:
            return evento
        self._seq += 1
        completo = {"seq": self._seq, "ts": utcnow().isoformat(), **evento}
        self._historico.append(completo)
        for fila in self._assinantes:
            fila.put_nowait(completo)
        return completo

    def encerrar(self) -> None:
        if self._encerrado:
            return
        self._encerrado = True
        for fila in self._assinantes:
            fila.put_nowait(_FIM)

    async def assinar(
        self, *, desde: int = 0, keepalive_s: float = 15.0
    ) -> AsyncIterator[Evento | None]:
        """Itera eventos com seq > `desde`; `None` indica um keepalive (sem novidades)."""
        fila: asyncio.Queue[Evento] = asyncio.Queue()
        pendentes = [e for e in self._historico if e["seq"] > desde]
        encerrado = self._encerrado
        if not encerrado:
            self._assinantes.add(fila)
        try:
            for evento in pendentes:
                yield evento
            if encerrado:
                return
            while True:
                try:
                    evento = await asyncio.wait_for(fila.get(), timeout=keepalive_s)
                except TimeoutError:
                    yield None
                    continue
                if evento is _FIM:
                    return
                yield evento
        finally:
            self._assinantes.discard(fila)


def formatar_sse(evento: Evento) -> str:
    dados = json.dumps(evento, ensure_ascii=False, default=str)
    return f"id: {evento['seq']}\nevent: {evento['tipo']}\ndata: {dados}\n\n"
