"""Erros de negócio e respostas de erro padronizadas da API.

Formato: {"detail": "<mensagem amigável>", "codigo": "<identificador estável>", ...}.
Erros de validação NUNCA ecoam o valor enviado (poderia ser uma senha).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class ErroApi(Exception):
    def __init__(
        self,
        status: int,
        mensagem: str,
        codigo: str = "erro",
        *,
        extras: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(mensagem)
        self.status = status
        self.mensagem = mensagem
        self.codigo = codigo
        self.extras = extras or {}
        self.headers = headers


def _campo(loc: tuple[Any, ...]) -> str:
    partes = [str(p) for p in loc if p not in ("body", "query", "path", "header")]
    return ".".join(partes) or "requisicao"


def registrar_handlers(app: FastAPI) -> None:
    @app.exception_handler(ErroApi)
    async def _erro_api(_: Request, exc: ErroApi) -> JSONResponse:
        return JSONResponse(
            {"detail": exc.mensagem, "codigo": exc.codigo, **exc.extras},
            status_code=exc.status,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def _validacao(_: Request, exc: RequestValidationError) -> JSONResponse:
        erros = []
        for erro in exc.errors():
            mensagem = str(erro.get("msg", "Valor inválido."))
            mensagem = mensagem.removeprefix("Value error, ")
            erros.append({"campo": _campo(tuple(erro.get("loc", ()))), "mensagem": mensagem})
        resumo = erros[0]["mensagem"] if len(erros) == 1 else "Revise os campos destacados."
        return JSONResponse(
            {"detail": resumo, "codigo": "validacao", "erros": erros}, status_code=422
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        codigos = {401: "nao_autenticado", 403: "sem_permissao", 404: "nao_encontrado"}
        detalhe = exc.detail if isinstance(exc.detail, str) else "Erro na requisição."
        if exc.status_code == 404 and detalhe == "Not Found":
            detalhe = "Recurso não encontrado."
        return JSONResponse(
            {"detail": detalhe, "codigo": codigos.get(exc.status_code, "erro")},
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def _inesperado(_: Request, exc: Exception) -> JSONResponse:
        logger.error("Erro inesperado na API (%s)", type(exc).__name__, exc_info=exc)
        return JSONResponse(
            {"detail": "Erro interno inesperado. Tente novamente.", "codigo": "erro_interno"},
            status_code=500,
        )
