from fastapi import APIRouter

from app.api.routes import (
    auditoria,
    auth,
    catalogo,
    configuracao,
    conselhos,
    exportacoes,
    health,
    painel,
    sync,
    usuarios,
)

api_router = APIRouter()
for modulo in (
    health,
    auth,
    usuarios,
    configuracao,
    catalogo,
    sync,
    painel,
    conselhos,
    exportacoes,
    auditoria,
):
    api_router.include_router(modulo.router)
