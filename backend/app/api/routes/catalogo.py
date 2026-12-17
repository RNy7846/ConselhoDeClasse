"""Catálogo de cursos, períodos, turmas e disciplinas, filtrado pelo escopo do usuário."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.deps import Db, UsuarioAtual
from app.core.errors import ErroApi
from app.models.academic import Curso, Disciplina, OfertaDisciplina, PeriodoLetivo, Turma
from app.schemas.catalogo import CursoOut, DisciplinaOut, PeriodoOut, TurmaOut
from app.services.escopo import resolver_escopo

router = APIRouter(prefix="/catalogo", tags=["Catálogo"])

AnoLetivo = Annotated[int | None, Query(ge=2000, le=2100)]


@router.get("/anos", response_model=list[int])
async def anos(_: UsuarioAtual, db: Db) -> list[int]:
    return list(
        await db.scalars(select(Turma.ano_letivo).distinct().order_by(Turma.ano_letivo.desc()))
    )


@router.get("/cursos", response_model=list[CursoOut])
async def cursos(_: UsuarioAtual, db: Db) -> Sequence[Curso]:
    return (await db.scalars(select(Curso).order_by(Curso.nome))).all()


@router.get("/periodos", response_model=list[PeriodoOut])
async def periodos(
    _: UsuarioAtual, db: Db, ano_letivo: AnoLetivo = None
) -> Sequence[PeriodoLetivo]:
    consulta = select(PeriodoLetivo).order_by(PeriodoLetivo.ano_letivo.desc(), PeriodoLetivo.ordem)
    if ano_letivo is not None:
        consulta = consulta.where(PeriodoLetivo.ano_letivo == ano_letivo)
    return (await db.scalars(consulta)).all()


@router.get("/turmas", response_model=list[TurmaOut])
async def turmas(usuario: UsuarioAtual, db: Db, ano_letivo: AnoLetivo = None) -> list[TurmaOut]:
    escopo = await resolver_escopo(db, usuario)
    consulta = select(Turma).options(selectinload(Turma.curso)).order_by(Turma.nome)
    if ano_letivo is not None:
        consulta = consulta.where(Turma.ano_letivo == ano_letivo)
    if not escopo.acesso_total:
        consulta = consulta.where(Turma.id.in_(escopo.turma_ids))
    return [
        TurmaOut(
            id=t.id,
            codigo_sige=t.codigo_sige,
            ano_letivo=t.ano_letivo,
            nome=t.nome,
            serie=t.serie,
            turno=t.turno,
            curso_id=t.curso_id,
            curso_nome=t.curso.nome if t.curso else None,
            ativa=t.ativa,
        )
        for t in (await db.scalars(consulta)).all()
    ]


@router.get("/disciplinas", response_model=list[DisciplinaOut])
async def disciplinas(
    usuario: UsuarioAtual, db: Db, turma_id: Annotated[int | None, Query(gt=0)] = None
) -> Sequence[Disciplina]:
    escopo = await resolver_escopo(db, usuario)
    consulta = select(Disciplina).order_by(Disciplina.nome)
    if turma_id is not None:
        if not escopo.pode_ver_turma(turma_id):
            raise ErroApi(403, "Você não tem acesso a esta turma.", "sem_permissao")
        consulta = consulta.join(OfertaDisciplina).where(OfertaDisciplina.turma_id == turma_id)
        permitidas = escopo.disciplinas_da_turma(turma_id)
        if permitidas is not None:
            consulta = consulta.where(Disciplina.id.in_(permitidas))
    elif not escopo.acesso_total:
        visiveis = (
            select(OfertaDisciplina.disciplina_id)
            .where(OfertaDisciplina.turma_id.in_(escopo.turmas_completas))
            .scalar_subquery()
        )
        consulta = consulta.where(
            Disciplina.id.in_(visiveis) | Disciplina.id.in_({d for _, d in escopo.pares})
        )
    return (await db.scalars(consulta)).all()
