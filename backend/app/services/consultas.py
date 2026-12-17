"""Consultas com escopo usadas tanto pelas telas quanto pelas exportações.

Mantê-las num só lugar garante que um PDF ou uma planilha mostre exatamente os mesmos
números que a equipe viu no painel, com as mesmas regras de acesso.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ErroApi
from app.models.academic import Turma
from app.models.enums import PerfilUsuario
from app.models.user import User
from app.schemas.painel import FichaAlunoOut, PainelTurmaOut, Recorte
from app.services.configuracao import obter_parametros
from app.services.escopo import resolver_escopo
from app.services.ficha import (
    carregar_ficha_base,
    encaminhamentos_do_aluno,
    localizar_turma_do_aluno,
    montar_ficha,
)
from app.services.painel import carregar_base, montar_painel_turma, parametros_analiticos


async def painel_da_turma(
    db: AsyncSession,
    usuario: User,
    settings: Settings,
    turma_id: int,
    periodo: int | None = None,
    recorte: Recorte = "acumulado",
    disciplina_id: int | None = None,
) -> PainelTurmaOut:
    turma = await db.get(Turma, turma_id)
    if turma is None:
        raise ErroApi(404, "Turma não encontrada.", "nao_encontrado")
    escopo = await resolver_escopo(db, usuario)
    if not escopo.pode_ver_turma(turma_id):
        raise ErroApi(403, "Você não tem acesso a esta turma.", "sem_permissao")
    base = await carregar_base(db, escopo, turma.ano_letivo, turma_ids=[turma_id])
    if disciplina_id is not None and (turma_id, disciplina_id) not in base.ofertas:
        raise ErroApi(404, "Disciplina não encontrada nesta turma.", "nao_encontrado")
    inst = await obter_parametros(db, settings)
    return montar_painel_turma(
        base, turma_id, parametros_analiticos(inst), periodo, recorte, disciplina_id
    )


async def ficha_do_aluno(
    db: AsyncSession,
    usuario: User,
    settings: Settings,
    aluno_id: int,
    turma_id: int | None = None,
    ano_letivo: int | None = None,
) -> FichaAlunoOut:
    escopo = await resolver_escopo(db, usuario)
    inst = await obter_parametros(db, settings)
    turma_escolhida, turmas = await localizar_turma_do_aluno(
        db, escopo, aluno_id, ano_letivo or inst.ano_letivo_atual, turma_id
    )
    base, matricula = await carregar_ficha_base(db, escopo, turma_escolhida, aluno_id)
    return montar_ficha(
        base,
        matricula,
        parametros_analiticos(inst),
        turmas,
        await encaminhamentos_do_aluno(db, escopo, aluno_id),
        # Nome do responsável: dado de terceiro, só para quem convoca famílias.
        exibir_responsavel=usuario.perfil is not PerfilUsuario.PROFESSOR,
    )
