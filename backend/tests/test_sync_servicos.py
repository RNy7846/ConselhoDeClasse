from __future__ import annotations

import asyncio
import json

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.academic import Matricula, RegistroAcademico, Turma
from app.models.enums import SituacaoMatricula, TipoSync
from app.services.sync.eventos import CanalEventos, formatar_sse
from app.services.sync.persistencia import persistir_coleta
from scraper.base import ConfigColetor
from scraper.mock import MockSigeCollector
from scraper.models import (
    AlunoColetado,
    CredenciaisSige,
    DisciplinaColetada,
    PacoteTurma,
    PeriodoColetado,
    RegistroColetado,
    TurmaColetada,
)


async def test_canal_reenvia_historico_e_encerra() -> None:
    canal = CanalEventos()
    for i in range(3):
        canal.publicar({"tipo": "log", "mensagem": f"m{i}"})
    canal.encerrar()
    canal.publicar({"tipo": "log", "mensagem": "ignorado"})
    recebidos = [e async for e in canal.assinar(desde=1)]
    assert [e["seq"] for e in recebidos if e] == [2, 3]


async def test_canal_entrega_ao_vivo_e_keepalive() -> None:
    canal = CanalEventos()
    recebidos: list[object] = []

    async def ouvir() -> None:
        async for evento in canal.assinar(keepalive_s=0.01):
            recebidos.append(evento)
            if evento is None and len(recebidos) == 1:
                canal.publicar({"tipo": "progresso", "mensagem": "ok"})
            elif evento is not None:
                canal.encerrar()

    async with asyncio.timeout(5):
        await ouvir()
    assert recebidos[0] is None
    assert isinstance(recebidos[-1], dict) and recebidos[-1]["mensagem"] == "ok"


def test_formato_sse() -> None:
    texto = formatar_sse({"seq": 7, "tipo": "log", "mensagem": "Olá"})
    linhas = texto.split("\n")
    assert linhas[0] == "id: 7" and linhas[1] == "event: log"
    assert json.loads(linhas[2].removeprefix("data: "))["mensagem"] == "Olá"
    assert texto.endswith("\n\n")


async def _coletar_mock() -> tuple[list[PeriodoColetado], list[PacoteTurma]]:
    coletor = MockSigeCollector(ConfigColetor(mock_intervalo_s=0))
    await coletor.autenticar(CredenciaisSige("u", "s"))
    periodos = await coletor.listar_periodos(2026)

    async def nada(_d: str, _f: float) -> None:
        return None

    pacotes = [
        await coletor.coletar_turma(t, periodos, nada) for t in await coletor.listar_turmas(2026)
    ]
    return periodos, pacotes


async def test_completa_desativa_turmas_que_sumiram(session: AsyncSession) -> None:
    periodos, pacotes = await _coletar_mock()
    await persistir_coleta(
        session, job_id=None, ano_letivo=2026, tipo=TipoSync.COMPLETA,
        periodos=periodos, periodos_coletados=periodos, pacotes=pacotes,
    )  # fmt: skip
    await session.commit()
    est = await persistir_coleta(
        session, job_id=None, ano_letivo=2026, tipo=TipoSync.COMPLETA,
        periodos=periodos, periodos_coletados=periodos, pacotes=pacotes[:5],
    )  # fmt: skip
    await session.commit()
    assert est["turmas"] == 5
    inativas = (await session.scalars(select(Turma.nome).where(Turma.ativa.is_(False)))).all()
    assert inativas == [pacotes[5].turma.nome]
    # Nunca há dois registros "atuais" para a mesma chave.
    duplicados = await session.scalar(
        select(func.count()).select_from(
            select(
                RegistroAcademico.aluno_id,
                RegistroAcademico.disciplina_id,
                RegistroAcademico.periodo_id,
            )
            .where(RegistroAcademico.is_current)
            .group_by(
                RegistroAcademico.aluno_id,
                RegistroAcademico.disciplina_id,
                RegistroAcademico.periodo_id,
            )
            .having(func.count() > 1)
            .subquery()
        )
    )
    assert duplicados == 0


async def test_persistencia_saneia_dados_estranhos(session: AsyncSession) -> None:
    periodo = PeriodoColetado(codigo_sige="P1", ordem=1, nome="1º Bimestre", ano_letivo=2026)
    pacote = PacoteTurma(
        turma=TurmaColetada(codigo_sige="T1", nome="Turma 1", ano_letivo=2026),
        disciplinas=[DisciplinaColetada(codigo_sige="MAT", nome="Matemática")],
        alunos=[AlunoColetado(matricula_sige="1", nome="Aluno", situacao="em_marte")],
        registros=[
            RegistroColetado("1", "MAT", 1, 12.0, None, -3, 10, 10),  # nota e faltas inválidas
            RegistroColetado("2", "MAT", 1, 5.0, None, 0, 10, 10),  # aluno desconhecido
            RegistroColetado("1", "MAT", 2, 5.0, None, 0, 10, 10),  # período não coletado
        ],
        avisos=["aviso do coletor"],
    )
    est = await persistir_coleta(
        session, job_id=None, ano_letivo=2026, tipo=TipoSync.INCREMENTAL,
        periodos=[periodo], periodos_coletados=[periodo], pacotes=[pacote],
    )  # fmt: skip
    await session.commit()
    assert est["registros"] == 1
    avisos = " | ".join(est["avisos"])
    assert "em_marte" in avisos
    assert "fora da escala" in avisos
    assert "2 lançamento(s)" in avisos
    assert "Turma 1: aviso do coletor" in avisos
    registro = await session.scalar(select(RegistroAcademico))
    assert registro is not None and registro.nota is None and registro.faltas == 0
    matricula = await session.scalar(select(Matricula))
    assert matricula is not None and matricula.situacao is SituacaoMatricula.ATIVA
