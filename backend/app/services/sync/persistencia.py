"""Grava o resultado de uma coleta como um novo snapshot (transação única).

1. Upsert dos cadastros pela chave do SIGE (cursos, períodos, disciplinas, turmas,
   ofertas, alunos, matrículas).
2. Cria o snapshot.
3. Marca como não-atuais os registros das turmas × períodos coletados.
4. Insere os novos registros como atuais.
Se qualquer passo falhar, nada é gravado (rollback de quem chamou).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Iterator, Sequence
from typing import Any, TypeVar

from sqlalchemy import insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.types import utcnow
from app.models.academic import (
    Aluno,
    Curso,
    Disciplina,
    Matricula,
    OfertaDisciplina,
    PeriodoLetivo,
    RegistroAcademico,
    Turma,
)
from app.models.enums import SituacaoMatricula, TipoSync
from app.models.sync import Snapshot
from scraper.models import (
    AlunoColetado,
    CursoColetado,
    DisciplinaColetada,
    PacoteTurma,
    PeriodoColetado,
    TurmaColetada,
)

T = TypeVar("T")
_LOTE = 500
_MAX_AVISOS = 30


def _lotes(itens: Sequence[T], tamanho: int = _LOTE) -> Iterator[Sequence[T]]:
    for i in range(0, len(itens), tamanho):
        yield itens[i : i + tamanho]


def _unicos(itens: Iterable[T], chave: Any) -> dict[Any, T]:
    """Último vence (a coleta mais recente prevalece em duplicatas)."""
    return {chave(item): item for item in itens}


async def _upsert_periodos(
    s: AsyncSession, ano: int, periodos: Sequence[PeriodoColetado]
) -> dict[int, PeriodoLetivo]:
    existentes = {
        p.ordem: p
        for p in await s.scalars(select(PeriodoLetivo).where(PeriodoLetivo.ano_letivo == ano))
    }
    for dto in periodos:
        p = existentes.get(dto.ordem)
        if p is None:
            p = PeriodoLetivo(ano_letivo=ano, ordem=dto.ordem)
            s.add(p)
            existentes[dto.ordem] = p
        p.nome = dto.nome[:60]
        p.codigo_sige = dto.codigo_sige[:64]
        p.data_inicio = dto.data_inicio
        p.data_fim = dto.data_fim
        p.encerrado = dto.encerrado
    return existentes


async def _upsert_cursos(s: AsyncSession, cursos: Iterable[CursoColetado]) -> dict[str, Curso]:
    todos = list((await s.scalars(select(Curso))).all())
    por_codigo = {c.codigo_sige: c for c in todos if c.codigo_sige}
    por_nome = {c.nome: c for c in todos}
    resultado: dict[str, Curso] = {}
    for dto in _unicos(cursos, lambda c: c.codigo_sige or c.nome).values():
        curso = (por_codigo.get(dto.codigo_sige) if dto.codigo_sige else None) or por_nome.get(
            dto.nome
        )
        if curso is None:
            curso = Curso(nome=dto.nome[:150], codigo_sige=dto.codigo_sige)
            s.add(curso)
        else:
            curso.nome = dto.nome[:150]
            curso.codigo_sige = dto.codigo_sige or curso.codigo_sige
        por_nome[dto.nome] = curso
        if dto.codigo_sige:
            por_codigo[dto.codigo_sige] = curso
        resultado[dto.codigo_sige or dto.nome] = curso
    return resultado


async def _upsert_disciplinas(
    s: AsyncSession, disciplinas: Iterable[DisciplinaColetada]
) -> dict[str, Disciplina]:
    dtos = _unicos(disciplinas, lambda d: d.codigo_sige)
    existentes: dict[str, Disciplina] = {}
    for lote in _lotes(list(dtos)):
        for d in await s.scalars(select(Disciplina).where(Disciplina.codigo_sige.in_(lote))):
            existentes[d.codigo_sige] = d
    for codigo, dto in dtos.items():
        disc = existentes.get(codigo)
        if disc is None:
            disc = Disciplina(codigo_sige=codigo)
            s.add(disc)
            existentes[codigo] = disc
        disc.nome = dto.nome[:150]
        if dto.area_conhecimento:
            disc.area_conhecimento = dto.area_conhecimento[:80]
    return existentes


async def _upsert_turmas(
    s: AsyncSession, ano: int, turmas: Iterable[TurmaColetada], cursos: dict[str, Curso]
) -> dict[str, Turma]:
    dtos = _unicos(turmas, lambda t: t.codigo_sige)
    existentes = {
        t.codigo_sige: t
        for t in await s.scalars(
            select(Turma).where(Turma.ano_letivo == ano, Turma.codigo_sige.in_(list(dtos)))
        )
    }
    for codigo, dto in dtos.items():
        turma = existentes.get(codigo)
        if turma is None:
            turma = Turma(codigo_sige=codigo, ano_letivo=ano)
            s.add(turma)
            existentes[codigo] = turma
        turma.nome = dto.nome[:120]
        turma.serie = dto.serie[:40] if dto.serie else None
        turma.turno = dto.turno[:20] if dto.turno else None
        turma.ativa = True
        if dto.curso is not None:
            # IDs (e não o relacionamento) evitam carregamento implícito em modo async.
            turma.curso_id = cursos[dto.curso.codigo_sige or dto.curso.nome].id
    return existentes


async def _upsert_alunos(s: AsyncSession, alunos: Iterable[AlunoColetado]) -> dict[str, Aluno]:
    dtos = _unicos(alunos, lambda a: a.matricula_sige)
    existentes: dict[str, Aluno] = {}
    for lote in _lotes(list(dtos)):
        for a in await s.scalars(select(Aluno).where(Aluno.matricula_sige.in_(lote))):
            existentes[a.matricula_sige] = a
    for matricula, dto in dtos.items():
        aluno = existentes.get(matricula)
        if aluno is None:
            aluno = Aluno(matricula_sige=matricula)
            s.add(aluno)
            existentes[matricula] = aluno
        aluno.nome = dto.nome[:200]
        aluno.nome_social = dto.nome_social
        aluno.responsavel_nome = dto.responsavel_nome
    return existentes


def _situacao(valor: str, avisos: list[str]) -> SituacaoMatricula:
    try:
        return SituacaoMatricula(valor)
    except ValueError:
        avisos.append(f"Situação de matrícula '{valor}' desconhecida: considerada ativa.")
        return SituacaoMatricula.ATIVA


def _nota(valor: float | None, contador: list[int]) -> float | None:
    if valor is None:
        return None
    if not 0 <= valor <= 10:
        contador[0] += 1
        return None
    return round(valor, 2)


async def persistir_coleta(
    s: AsyncSession,
    *,
    job_id: uuid.UUID | None,
    ano_letivo: int,
    tipo: TipoSync,
    periodos: Sequence[PeriodoColetado],
    periodos_coletados: Sequence[PeriodoColetado],
    pacotes: Sequence[PacoteTurma],
) -> dict[str, Any]:
    avisos: list[str] = []
    periodo_por_ordem = await _upsert_periodos(s, ano_letivo, periodos)
    cursos = await _upsert_cursos(s, (p.turma.curso for p in pacotes if p.turma.curso))
    await s.flush()  # cursos novos precisam de id antes das turmas
    disciplinas = await _upsert_disciplinas(s, (d for p in pacotes for d in p.disciplinas))
    turmas = await _upsert_turmas(s, ano_letivo, (p.turma for p in pacotes), cursos)
    alunos = await _upsert_alunos(s, (a for p in pacotes for a in p.alunos))
    await s.flush()

    turma_ids = sorted({turmas[p.turma.codigo_sige].id for p in pacotes})
    if tipo is TipoSync.COMPLETA:
        # Turmas do ano que sumiram do SIGE deixam de aparecer como ativas.
        await s.execute(
            update(Turma)
            .where(Turma.ano_letivo == ano_letivo, Turma.id.not_in(turma_ids))
            .values(ativa=False)
            .execution_options(synchronize_session=False)
        )

    # Ofertas (turma × disciplina) e matrículas (aluno × turma)
    ofertas = {
        (o.turma_id, o.disciplina_id): o
        for o in await s.scalars(
            select(OfertaDisciplina).where(OfertaDisciplina.turma_id.in_(turma_ids))
        )
    }
    matriculas = {
        (m.aluno_id, m.turma_id): m
        for m in await s.scalars(select(Matricula).where(Matricula.turma_id.in_(turma_ids)))
    }
    for pacote in pacotes:
        turma = turmas[pacote.turma.codigo_sige]
        for dto in pacote.disciplinas:
            disc = disciplinas[dto.codigo_sige]
            oferta = ofertas.get((turma.id, disc.id))
            if oferta is None:
                oferta = OfertaDisciplina(turma_id=turma.id, disciplina_id=disc.id)
                s.add(oferta)
                ofertas[(turma.id, disc.id)] = oferta
            oferta.professor_nome = dto.professor_nome
            oferta.carga_horaria_anual = dto.carga_horaria_anual
        for dto_aluno in pacote.alunos:
            aluno = alunos[dto_aluno.matricula_sige]
            matricula = matriculas.get((aluno.id, turma.id))
            if matricula is None:
                matricula = Matricula(aluno_id=aluno.id, turma_id=turma.id)
                s.add(matricula)
                matriculas[(aluno.id, turma.id)] = matricula
            matricula.situacao = _situacao(dto_aluno.situacao, avisos)
            matricula.numero_chamada = dto_aluno.numero_chamada

    snapshot = Snapshot(
        sync_job_id=job_id,
        ano_letivo=ano_letivo,
        tipo=tipo,
        escopo={
            "turma_ids": turma_ids,
            "periodo_ordens": sorted(p.ordem for p in periodos_coletados),
        },
        rotulo=(
            f"{'Completa' if tipo is TipoSync.COMPLETA else 'Incremental'} · "
            + ", ".join(p.nome for p in periodos_coletados)
        )[:120],
    )
    s.add(snapshot)
    await s.flush()

    ordens_coletadas = {p.ordem for p in periodos_coletados}
    periodo_ids = sorted(periodo_por_ordem[o].id for o in ordens_coletadas)
    snapshot.escopo = {**snapshot.escopo, "periodo_ids": periodo_ids}
    if turma_ids and periodo_ids:
        await s.execute(
            update(RegistroAcademico)
            .where(
                RegistroAcademico.turma_id.in_(turma_ids),
                RegistroAcademico.periodo_id.in_(periodo_ids),
                RegistroAcademico.is_current.is_(True),
            )
            .values(is_current=False)
            .execution_options(synchronize_session=False)
        )

    agora = utcnow()
    linhas: dict[tuple[int, int, int, int], dict[str, Any]] = {}
    notas_invalidas = [0]
    ignorados = 0
    for pacote in pacotes:
        turma = turmas[pacote.turma.codigo_sige]
        for r in pacote.registros:
            aluno_r = alunos.get(r.matricula_sige)
            disc_r = disciplinas.get(r.disciplina_codigo)
            periodo = periodo_por_ordem.get(r.periodo_ordem)
            if (
                aluno_r is None
                or disc_r is None
                or periodo is None
                or r.periodo_ordem not in ordens_coletadas
            ):
                ignorados += 1
                continue
            linhas[(aluno_r.id, turma.id, disc_r.id, periodo.id)] = {
                "snapshot_id": snapshot.id,
                "aluno_id": aluno_r.id,
                "turma_id": turma.id,
                "disciplina_id": disc_r.id,
                "periodo_id": periodo.id,
                "nota": _nota(r.nota, notas_invalidas),
                "nota_recuperacao": _nota(r.nota_recuperacao, notas_invalidas),
                "faltas": max(0, r.faltas),
                "aulas_dadas": r.aulas_dadas
                if r.aulas_dadas is None or r.aulas_dadas >= 0
                else None,
                "aulas_previstas": r.aulas_previstas
                if r.aulas_previstas is None or r.aulas_previstas >= 0
                else None,
                "situacao_sige": r.situacao_sige[:60] if r.situacao_sige else None,
                "is_current": True,
                "coletado_em": agora,
            }
    valores = list(linhas.values())
    for lote in _lotes(valores, 1000):
        await s.execute(insert(RegistroAcademico), list(lote))
    snapshot.total_registros = len(valores)

    if notas_invalidas[0]:
        avisos.append(f"{notas_invalidas[0]} nota(s) fora da escala 0–10 foram descartadas.")
    if ignorados:
        avisos.append(f"{ignorados} lançamento(s) sem aluno, disciplina ou período correspondente.")
    for pacote in pacotes:
        avisos.extend(f"{pacote.turma.nome}: {a}" for a in pacote.avisos)

    return {
        "snapshot_id": snapshot.id,
        "turmas": len(turma_ids),
        "alunos": len({a for p in pacotes for a in (x.matricula_sige for x in p.alunos)}),
        "disciplinas": len({d.codigo_sige for p in pacotes for d in p.disciplinas}),
        "periodos": sorted(ordens_coletadas),
        "registros": len(valores),
        "avisos": avisos[:_MAX_AVISOS],
        "total_avisos": len(avisos),
    }
