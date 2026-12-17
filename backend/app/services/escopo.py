"""RBAC por dados: o que cada usuário pode ver (turmas e disciplinas).

- gestao: tudo.
- coordenacao: turmas dos cursos vinculados, turmas vinculadas inteiras, ou pares
  turma × disciplina específicos.
- professor: apenas pares turma × disciplina em que leciona.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field

from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ErroApi
from app.models.academic import Curso, Disciplina, OfertaDisciplina, Turma
from app.models.enums import PerfilUsuario
from app.models.user import EscopoAcesso, User
from app.schemas.usuarios import EscopoIn


@dataclass(frozen=True)
class EscopoEfetivo:
    acesso_total: bool
    turmas_completas: frozenset[int] = field(default_factory=frozenset)
    pares: frozenset[tuple[int, int]] = field(default_factory=frozenset)

    @property
    def turma_ids(self) -> frozenset[int]:
        return self.turmas_completas | {t for t, _ in self.pares}

    def pode_ver_turma(self, turma_id: int) -> bool:
        return self.acesso_total or turma_id in self.turma_ids

    def disciplinas_da_turma(self, turma_id: int) -> frozenset[int] | None:
        """None = todas as disciplinas da turma; conjunto vazio = nenhuma."""
        if self.acesso_total or turma_id in self.turmas_completas:
            return None
        return frozenset(d for t, d in self.pares if t == turma_id)

    def pode_ver(self, turma_id: int, disciplina_id: int) -> bool:
        permitidas = self.disciplinas_da_turma(turma_id)
        return permitidas is None or disciplina_id in permitidas


async def resolver_escopo(session: AsyncSession, usuario: User) -> EscopoEfetivo:
    if usuario.perfil is PerfilUsuario.GESTAO:
        return EscopoEfetivo(acesso_total=True)
    escopos = (
        await session.scalars(select(EscopoAcesso).where(EscopoAcesso.usuario_id == usuario.id))
    ).all()
    cursos = {e.curso_id for e in escopos if e.curso_id is not None and e.turma_id is None}
    completas = {e.turma_id for e in escopos if e.turma_id is not None and e.disciplina_id is None}
    pares = {
        (e.turma_id, e.disciplina_id)
        for e in escopos
        if e.turma_id is not None and e.disciplina_id is not None
    }
    if cursos:
        completas |= set(await session.scalars(select(Turma.id).where(Turma.curso_id.in_(cursos))))
    return EscopoEfetivo(False, frozenset(completas), frozenset(pares))


async def _contar(session: AsyncSession, modelo: type, ids: set[int]) -> int:
    if not ids:
        return 0
    return int(
        await session.scalar(select(func.count()).select_from(modelo).where(modelo.id.in_(ids)))  # type: ignore[attr-defined]
        or 0
    )


async def validar_escopos(
    session: AsyncSession, perfil: PerfilUsuario, escopos: Sequence[EscopoIn]
) -> None:
    """Valida regras por perfil e a existência dos registros referenciados."""

    def erro(mensagem: str) -> ErroApi:
        return ErroApi(422, mensagem, "escopo_invalido")

    if perfil is PerfilUsuario.GESTAO:
        if escopos:
            raise erro("O perfil gestão tem acesso a tudo: não informe escopos.")
        return
    if not escopos:
        raise erro("Informe ao menos um curso, turma ou disciplina para este perfil.")

    for e in escopos:
        if perfil is PerfilUsuario.PROFESSOR and (e.turma_id is None or e.disciplina_id is None):
            raise erro("Para professores, cada vínculo deve ter turma e disciplina.")
        if perfil is PerfilUsuario.PROFESSOR and e.curso_id is not None:
            raise erro("Professores são vinculados a turmas e disciplinas, não a cursos.")
        if e.curso_id is None and e.turma_id is None:
            raise erro("Cada vínculo precisa de um curso ou de uma turma.")
        if e.disciplina_id is not None and e.turma_id is None:
            raise erro("Um vínculo com disciplina precisa indicar a turma.")
        if e.curso_id is not None and e.turma_id is not None:
            raise erro("Informe curso OU turma em cada vínculo, não ambos.")

    for modelo, ids, nome in (
        (Curso, {e.curso_id for e in escopos if e.curso_id}, "curso"),
        (Turma, {e.turma_id for e in escopos if e.turma_id}, "turma"),
        (Disciplina, {e.disciplina_id for e in escopos if e.disciplina_id}, "disciplina"),
    ):
        if await _contar(session, modelo, ids) != len(ids):
            raise erro(f"Há {nome}(s) inexistente(s) nos vínculos informados.")

    pares = {(e.turma_id, e.disciplina_id) for e in escopos if e.turma_id and e.disciplina_id}
    if pares:
        ofertadas = set(
            (
                await session.execute(
                    select(OfertaDisciplina.turma_id, OfertaDisciplina.disciplina_id).where(
                        tuple_(OfertaDisciplina.turma_id, OfertaDisciplina.disciplina_id).in_(pares)
                    )
                )
            ).tuples()
        )
        if ofertadas != pares:
            raise erro("Há disciplina(s) que não são ofertadas na turma indicada.")
