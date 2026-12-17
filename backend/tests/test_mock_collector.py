from __future__ import annotations

import pickle
from collections import defaultdict
from statistics import mean

import pytest

from scraper import criar_coletor
from scraper.base import ConfigColetor
from scraper.errors import (
    CaptchaDetectadoError,
    ErroAutenticacaoSige,
    SessaoExpiradaError,
)
from scraper.mock import MockSigeCollector, PerfilSimulado
from scraper.models import CredenciaisSige, PacoteTurma, PeriodoColetado

ANO = 2026
CONFIG = ConfigColetor(mock_intervalo_s=0, numero_periodos=4, mock_seed=42)


async def _sem_progresso(_descricao: str, _fracao: float) -> None:
    return None


async def coletar(
    config: ConfigColetor = CONFIG,
    *,
    periodos: set[int] | None = None,
    usuario: str = "secretaria",
) -> tuple[MockSigeCollector, list[PeriodoColetado], list[PacoteTurma]]:
    coletor = MockSigeCollector(config)
    await coletor.autenticar(CredenciaisSige(usuario, "segredo"))
    todos = await coletor.listar_periodos(ANO)
    alvo = [p for p in todos if periodos is None or p.ordem in periodos]
    pacotes = [
        await coletor.coletar_turma(t, alvo, _sem_progresso)
        for t in await coletor.listar_turmas(ANO)
    ]
    return coletor, todos, pacotes


async def test_fabrica_seleciona_mock() -> None:
    assert isinstance(criar_coletor("mock", CONFIG), MockSigeCollector)


async def test_cenario_tem_o_tamanho_esperado() -> None:
    _, periodos, pacotes = await coletar()
    assert [p.ordem for p in periodos] == [1, 2, 3, 4]
    assert [p.encerrado for p in periodos] == [True, True, True, False]
    assert len(pacotes) == 6
    for pacote in pacotes:
        ativos = [a for a in pacote.alunos if a.situacao == "ativa"]
        assert 25 <= len(ativos) <= 30
        assert len(pacote.disciplinas) == 8
        assert len({a.matricula_sige for a in pacote.alunos}) == len(pacote.alunos)
        assert sorted(a.numero_chamada or 0 for a in pacote.alunos) == list(
            range(1, len(pacote.alunos) + 1)
        )
    assert len({a.matricula_sige for p in pacotes for a in p.alunos}) == sum(
        len(p.alunos) for p in pacotes
    )


async def test_dados_sao_deterministicos_e_dependem_da_semente() -> None:
    _, _, a = await coletar()
    _, _, b = await coletar()
    _, _, c = await coletar(ConfigColetor(mock_intervalo_s=0, numero_periodos=4, mock_seed=7))
    assert [p.registros for p in a] == [p.registros for p in b]
    assert [p.alunos for p in a] == [p.alunos for p in b]
    assert [p.registros for p in a] != [p.registros for p in c]


async def test_coleta_incremental_reproduz_os_mesmos_valores() -> None:
    _, _, completa = await coletar()
    _, _, so_p2 = await coletar(periodos={2})
    for cheia, parcial in zip(completa, so_p2, strict=True):
        esperado = [r for r in cheia.registros if r.periodo_ordem == 2]
        assert parcial.registros == esperado
        assert parcial.registros


async def test_valores_respeitam_escala_e_aulas_dadas() -> None:
    _, _, pacotes = await coletar()
    for r in (r for p in pacotes for r in p.registros):
        assert r.nota is None or 0 <= r.nota <= 10
        assert r.nota_recuperacao is None or 0 <= r.nota_recuperacao <= 10
        assert r.aulas_dadas is not None and r.aulas_previstas is not None
        assert 0 <= r.faltas <= r.aulas_dadas <= r.aulas_previstas
        assert r.periodo_ordem in (1, 2, 3)  # 4º período ainda sem lançamentos


async def test_perfis_plantados_aparecem_nos_dados() -> None:
    coletor, _, pacotes = await coletar()
    notas: dict[PerfilSimulado, list[float]] = defaultdict(list)
    faltas: dict[PerfilSimulado, list[int]] = defaultdict(list)
    aulas: dict[PerfilSimulado, list[int]] = defaultdict(list)
    for pacote in pacotes:
        perfis_turma = {coletor.perfil_planejado(a.matricula_sige) for a in pacote.alunos}
        assert {
            PerfilSimulado.EXEMPLAR,
            PerfilSimulado.DIFICULDADE_APRENDIZAGEM,
            PerfilSimulado.INFREQUENTE,
            PerfilSimulado.QUEDA_BRUSCA,
            PerfilSimulado.LIMITROFE,
            PerfilSimulado.ATENCAO_FREQUENCIA,
        } <= perfis_turma
        for r in pacote.registros:
            perfil = coletor.perfil_planejado(r.matricula_sige)
            assert perfil is not None
            if r.nota is not None:
                notas[perfil].append(r.nota)
            faltas[perfil].append(r.faltas)
            aulas[perfil].append(r.aulas_dadas or 0)

    def frequencia(perfil: PerfilSimulado) -> float:
        return 100 * (1 - sum(faltas[perfil]) / sum(aulas[perfil]))

    assert mean(notas[PerfilSimulado.EXEMPLAR]) >= 8.0
    assert frequencia(PerfilSimulado.EXEMPLAR) >= 95
    assert mean(notas[PerfilSimulado.INFREQUENTE]) < 5.0
    assert frequencia(PerfilSimulado.INFREQUENTE) < 75  # reprovaria por faltas
    assert mean(notas[PerfilSimulado.DIFICULDADE_APRENDIZAGEM]) < 6.0
    assert frequencia(PerfilSimulado.DIFICULDADE_APRENDIZAGEM) >= 90  # presente, nota baixa
    assert mean(notas[PerfilSimulado.ATENCAO_FREQUENCIA]) >= 7.0
    assert 65 <= frequencia(PerfilSimulado.ATENCAO_FREQUENCIA) < 80
    assert 5.0 <= mean(notas[PerfilSimulado.LIMITROFE]) <= 6.6


async def test_queda_brusca_no_periodo_mais_recente() -> None:
    coletor, _, pacotes = await coletar()
    queda = coletor.periodo_queda
    assert queda == 3
    alunos_com_queda = 0
    for pacote in pacotes:
        por_aluno: dict[str, dict[str, dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
        for r in pacote.registros:
            if r.nota is not None:
                por_aluno[r.matricula_sige][r.disciplina_codigo][r.periodo_ordem] = r.nota
        for matricula, disciplinas in por_aluno.items():
            if coletor.perfil_planejado(matricula) is not PerfilSimulado.QUEDA_BRUSCA:
                continue
            quedas = [
                mean([n[o] for o in range(1, queda)]) - n[queda]
                for n in disciplinas.values()
                if queda in n
            ]
            assert max(quedas) >= 2.0, matricula
            alunos_com_queda += 1
    assert alunos_com_queda >= 6


async def test_transferidos_e_notas_pendentes() -> None:
    _, _, pacotes = await coletar()
    transferidos = [a for p in pacotes for a in p.alunos if a.situacao == "transferida"]
    assert len(transferidos) == 2
    matriculas = {a.matricula_sige for a in transferidos}
    ordens = {
        r.periodo_ordem for p in pacotes for r in p.registros if r.matricula_sige in matriculas
    }
    assert ordens == {1}

    terceiro_a = next(p for p in pacotes if p.turma.nome == "3º Ano A")
    pendentes = [
        r for r in terceiro_a.registros if r.disciplina_codigo == "QUI" and r.periodo_ordem == 3
    ]
    assert pendentes and all(r.nota is None for r in pendentes)
    assert any("ainda não lançadas" in a for a in terceiro_a.avisos)
    assert any("4º período" in a for a in terceiro_a.avisos)


async def test_progresso_reportado_por_disciplina() -> None:
    coletor = MockSigeCollector(CONFIG)
    await coletor.autenticar(CredenciaisSige("u", "s"))
    periodos = await coletor.listar_periodos(ANO)
    turma = (await coletor.listar_turmas(ANO))[0]
    eventos: list[tuple[str, float]] = []

    async def registrar(descricao: str, fracao: float) -> None:
        eventos.append((descricao, fracao))

    await coletor.coletar_turma(turma, periodos, registrar)
    assert len(eventos) == 8
    assert eventos[-1][1] == 1.0
    assert [f for _, f in eventos] == sorted(f for _, f in eventos)


@pytest.mark.parametrize(
    ("usuario", "senha", "erro"),
    [
        ("captcha", "x", CaptchaDetectadoError),
        ("secretaria", "errada", ErroAutenticacaoSige),
        ("", "x", ErroAutenticacaoSige),
    ],
)
async def test_gatilhos_de_login(usuario: str, senha: str, erro: type[Exception]) -> None:
    credenciais = CredenciaisSige(usuario, senha)
    with pytest.raises(erro):
        await MockSigeCollector(CONFIG).autenticar(credenciais)
    assert credenciais.descartadas


async def test_sessao_expira_apos_a_segunda_turma() -> None:
    coletor = MockSigeCollector(CONFIG)
    await coletor.autenticar(CredenciaisSige("expira", "x"))
    periodos = await coletor.listar_periodos(ANO)
    turmas = await coletor.listar_turmas(ANO)
    await coletor.coletar_turma(turmas[0], periodos, _sem_progresso)
    await coletor.coletar_turma(turmas[1], periodos, _sem_progresso)
    with pytest.raises(SessaoExpiradaError):
        await coletor.coletar_turma(turmas[2], periodos, _sem_progresso)


async def test_exige_login_antes_de_coletar() -> None:
    with pytest.raises(SessaoExpiradaError):
        await MockSigeCollector(CONFIG).listar_turmas(ANO)


async def test_credenciais_ficam_so_em_memoria() -> None:
    credenciais = CredenciaisSige("usuario.real", "SenhaSuperSecreta")
    assert "SenhaSuperSecreta" not in repr(credenciais)
    assert "usuario.real" not in str(credenciais)
    with pytest.raises(TypeError):
        pickle.dumps(credenciais)
    await MockSigeCollector(CONFIG).autenticar(credenciais)
    assert credenciais.descartadas
    with pytest.raises(Exception, match="descartadas"):
        _ = credenciais.senha
