"""Integridade do esquema: constraints, índices parciais, cascatas e tipos."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError, StatementError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.types import utcnow
from app.models import (
    Aluno,
    AuditLog,
    ConfiguracaoInstitucional,
    ConselhoClasse,
    Curso,
    Disciplina,
    EncaminhamentoConselho,
    EscopoAcesso,
    Matricula,
    OfertaDisciplina,
    PeriodoLetivo,
    RegistroAcademico,
    Snapshot,
    SyncJob,
    Turma,
    User,
)
from app.models.enums import (
    AcaoAuditoria,
    ModoColetor,
    PerfilUsuario,
    RegimeLetivo,
    StatusSync,
    TipoEncaminhamento,
    TipoSync,
)


async def _base_academica(session: AsyncSession) -> dict[str, int]:
    curso = Curso(nome="Técnico em Informática", codigo_sige="INF")
    turma = Turma(codigo_sige="3A-INF", ano_letivo=2026, nome="3º Ano A", curso=curso)
    disc = Disciplina(codigo_sige="MAT", nome="Matemática")
    p1 = PeriodoLetivo(ano_letivo=2026, ordem=1, nome="1º Bimestre")
    p2 = PeriodoLetivo(ano_letivo=2026, ordem=2, nome="2º Bimestre")
    aluno = Aluno(matricula_sige="2026001", nome="Ana Clara Lima")
    session.add_all([curso, turma, disc, p1, p2, aluno])
    await session.flush()
    session.add_all(
        [
            OfertaDisciplina(turma_id=turma.id, disciplina_id=disc.id, carga_horaria_anual=160),
            Matricula(aluno_id=aluno.id, turma_id=turma.id),
        ]
    )
    job = SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK)
    session.add(job)
    await session.flush()
    snap = Snapshot(sync_job_id=job.id, ano_letivo=2026, tipo=TipoSync.COMPLETA)
    session.add(snap)
    await session.flush()
    return {
        "curso": curso.id,
        "turma": turma.id,
        "disc": disc.id,
        "p1": p1.id,
        "p2": p2.id,
        "aluno": aluno.id,
        "snap": snap.id,
        "job": job.id,  # type: ignore[dict-item]
    }


def _registro(ids: dict[str, int], **kw: object) -> RegistroAcademico:
    dados: dict[str, object] = {
        "snapshot_id": ids["snap"],
        "aluno_id": ids["aluno"],
        "turma_id": ids["turma"],
        "disciplina_id": ids["disc"],
        "periodo_id": ids["p1"],
        "nota": 7.5,
        "faltas": 2,
        "aulas_dadas": 40,
    }
    dados.update(kw)
    return RegistroAcademico(**dados)


async def test_grafo_completo_persiste_e_le_tipos_corretos(session: AsyncSession):
    ids = await _base_academica(session)
    session.add(_registro(ids, nota=6.25, nota_recuperacao=7.0))
    await session.commit()

    reg = await session.scalar(select(RegistroAcademico))
    assert reg is not None
    assert isinstance(reg.nota, float) and reg.nota == 6.25
    assert reg.nota_efetiva == 7.0
    assert reg.is_current is True
    assert reg.coletado_em.tzinfo is not None  # UTC aware mesmo no SQLite

    job = await session.get(SyncJob, ids["job"])
    assert job is not None and job.status == StatusSync.NA_FILA
    assert job.filtros == {}


async def test_nota_nula_e_diferente_de_zero(session: AsyncSession):
    ids = await _base_academica(session)
    session.add(_registro(ids, nota=None, nota_recuperacao=None))
    await session.commit()
    reg = await session.scalar(select(RegistroAcademico))
    assert reg is not None and reg.nota is None and reg.nota_efetiva is None


@pytest.mark.parametrize(
    "campos",
    [
        {"nota": 10.5},
        {"nota": -0.1},
        {"nota_recuperacao": 11.0},
        {"faltas": -1},
        {"aulas_dadas": -3},
    ],
)
async def test_check_constraints_rejeitam_valores_invalidos(session: AsyncSession, campos):
    ids = await _base_academica(session)
    session.add(_registro(ids, **campos))
    with pytest.raises(IntegrityError):
        await session.commit()


@pytest.mark.parametrize("nota", [0.0, 10.0])
async def test_limites_exatos_da_nota_sao_aceitos(session: AsyncSession, nota):
    ids = await _base_academica(session)
    session.add(_registro(ids, nota=nota))
    await session.commit()


async def test_apenas_um_registro_atual_por_chave(session: AsyncSession):
    ids = await _base_academica(session)
    session.add(_registro(ids))
    await session.commit()

    snap2 = Snapshot(ano_letivo=2026, tipo=TipoSync.INCREMENTAL)
    session.add(snap2)
    await session.flush()
    session.add(_registro(ids, snapshot_id=snap2.id, nota=5.0))
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_fluxo_de_versionamento_preserva_historico(session: AsyncSession):
    ids = await _base_academica(session)
    session.add(_registro(ids, nota=8.0))
    await session.commit()

    snap2 = Snapshot(ano_letivo=2026, tipo=TipoSync.INCREMENTAL)
    session.add(snap2)
    await session.flush()
    # Fluxo do sync: aposenta a versão anterior e grava a nova como atual.
    await session.execute(
        update(RegistroAcademico)
        .where(
            RegistroAcademico.turma_id == ids["turma"],
            RegistroAcademico.periodo_id == ids["p1"],
            RegistroAcademico.is_current.is_(True),
        )
        .values(is_current=False)
    )
    session.add(_registro(ids, snapshot_id=snap2.id, nota=5.5))
    await session.commit()

    total = await session.scalar(select(func.count()).select_from(RegistroAcademico))
    atual = await session.scalar(
        select(RegistroAcademico).where(RegistroAcademico.is_current.is_(True))
    )
    assert total == 2
    assert atual is not None and atual.nota == 5.5 and atual.snapshot_id == snap2.id


async def test_apenas_uma_sincronizacao_executando(session: AsyncSession):
    session.add(
        SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, status=StatusSync.EXECUTANDO)
    )
    session.add(
        SyncJob(tipo=TipoSync.INCREMENTAL, modo_coletor=ModoColetor.MOCK, status=StatusSync.NA_FILA)
    )
    session.add(
        SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, status=StatusSync.CONCLUIDA)
    )
    session.add(
        SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, status=StatusSync.CONCLUIDA)
    )
    await session.commit()

    session.add(
        SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, status=StatusSync.EXECUTANDO)
    )
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_progresso_do_job_limitado_a_0_100(session: AsyncSession):
    session.add(SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, progresso=100.5))
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_enum_invalido_e_rejeitado(session: AsyncSession):
    session.add(User(email="x@escola.local", nome="X", password_hash="h", perfil="diretor"))
    with pytest.raises(StatementError):
        await session.commit()


async def test_cascata_ao_excluir_turma(session: AsyncSession):
    ids = await _base_academica(session)
    session.add(_registro(ids))
    conselho = ConselhoClasse(turma_id=ids["turma"], periodo_id=ids["p1"])
    session.add(conselho)
    await session.flush()
    session.add(
        EncaminhamentoConselho(
            conselho_id=conselho.id,
            aluno_id=ids["aluno"],
            tipo=TipoEncaminhamento.MONITORIA,
            descricao="Monitoria de Matemática às terças",
        )
    )
    await session.commit()

    turma = await session.get(Turma, ids["turma"])
    await session.delete(turma)
    await session.commit()

    for modelo in (
        RegistroAcademico,
        Matricula,
        OfertaDisciplina,
        ConselhoClasse,
        EncaminhamentoConselho,
    ):
        assert await session.scalar(select(func.count()).select_from(modelo)) == 0
    # O aluno e o curso continuam existindo.
    assert await session.get(Aluno, ids["aluno"]) is not None
    assert await session.get(Curso, ids["curso"]) is not None


async def test_excluir_usuario_preserva_auditoria_e_jobs(session: AsyncSession):
    user = User(
        email="gestao@escola.local", nome="Gestão", password_hash="h", perfil=PerfilUsuario.GESTAO
    )
    session.add(user)
    await session.flush()
    session.add(
        AuditLog(usuario_id=user.id, usuario_email=user.email, acao=AcaoAuditoria.SYNC_DISPARADA)
    )
    session.add(
        SyncJob(tipo=TipoSync.COMPLETA, modo_coletor=ModoColetor.MOCK, solicitado_por_id=user.id)
    )
    await session.commit()

    await session.delete(user)
    await session.commit()
    session.expire_all()

    log = await session.scalar(select(AuditLog))
    job = await session.scalar(select(SyncJob))
    assert log is not None and log.usuario_id is None and log.usuario_email == "gestao@escola.local"
    assert job is not None and job.solicitado_por_id is None


async def test_escopo_exige_curso_ou_turma(session: AsyncSession):
    user = User(
        email="prof@escola.local", nome="Prof", password_hash="h", perfil=PerfilUsuario.PROFESSOR
    )
    session.add(user)
    await session.flush()
    session.add(EscopoAcesso(usuario_id=user.id))
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_configuracao_e_registro_unico_e_coerente(session: AsyncSession):
    base = {
        "regime_letivo": RegimeLetivo.BIMESTRAL,
        "numero_periodos": 4,
        "ano_letivo_atual": 2026,
        "media_minima": 6.0,
        "frequencia_minima": 75.0,
        "frequencia_alerta": 80.0,
        "queda_brusca_limiar": 2.0,
        "salto_faltas_pp": 15.0,
        "media_minima_final": 5.0,
        "peso_media_anual": 0.6,
    }
    session.add(ConfiguracaoInstitucional(id=1, **base))
    await session.commit()

    session.add(ConfiguracaoInstitucional(id=2, **base))
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()

    cfg = await session.get(ConfiguracaoInstitucional, 1)
    assert cfg is not None
    cfg.frequencia_alerta = 70.0  # abaixo da mínima de 75%
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_datetime_ingenuo_e_recusado(session: AsyncSession):
    session.add(
        User(
            email="a@escola.local",
            nome="A",
            password_hash="h",
            perfil=PerfilUsuario.GESTAO,
            ultimo_login_em=datetime(2026, 1, 1, 12, 0),  # sem fuso
        )
    )
    with pytest.raises(StatementError):
        await session.commit()


async def test_datetime_volta_em_utc(session: AsyncSession):
    momento = datetime(2026, 3, 10, 15, 30, tzinfo=UTC)
    session.add(
        User(
            email="b@escola.local",
            nome="B",
            password_hash="h",
            perfil=PerfilUsuario.GESTAO,
            ultimo_login_em=momento,
        )
    )
    await session.commit()
    session.expire_all()
    user = await session.scalar(select(User))
    assert user is not None and user.ultimo_login_em == momento
    assert user.created_at <= utcnow()
