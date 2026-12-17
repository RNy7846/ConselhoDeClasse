"""Coletor real testado sem navegador: a API do portal é simulada com httpx.MockTransport."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date

import httpx
import pytest

from scraper import parsing
from scraper.base import ConfigColetor
from scraper.errors import (
    ErroColetor,
    ErroComunicacaoSige,
    ErroConfiguracaoColetor,
    SessaoExpiradaError,
)
from scraper.models import CredenciaisSige, TurmaColetada
from scraper.playwright_collector import FonteApiHttpx, PlaywrightSigeCollector
from scraper.selectors import SELETORES
from scraper.throttle import LimitadorRequisicoes

BASE = "https://sige.exemplo.test/"
CONFIG = ConfigColetor(base_url=BASE, intervalo_requisicoes_s=0, max_tentativas=3)

PERIODOS = [
    {"id": "P1", "numero": "1º Bimestre", "descricao": "1º Bimestre", "dataInicio": "2026-02-02",
     "dataFim": "06/04/2026", "encerrado": "Sim"},
    {"id": "P2", "numero": 2, "descricao": "2º Bimestre", "encerrado": False},
]  # fmt: skip
TURMAS = [
    {"id": "T 1/A", "descricao": "1º Ano A", "serie": {"descricao": "1ª série"},
     "turno": {"descricao": "Manhã"}, "curso": {"id": "EM", "nome": "Ensino Médio"}},
]  # fmt: skip
DISCIPLINAS = [
    {"id": "MAT", "nome": "Matemática", "professor": {"nome": "Prof. Ana"}, "cargaHoraria": "160"},
]
ALUNOS = [
    {"matricula": "001", "nome": "Aluno Um", "situacao": "Matriculado", "numeroChamada": "1"},
    {"matricula": "002", "nome": "Aluna Dois", "situacao": "Transferido", "numeroChamada": 2,
     "responsavel": {"nome": "Maria Dois"}},
    {"matricula": "003", "nome": "Aluno Três", "situacao": "Situação Estranha"},
]  # fmt: skip
DIARIO = {
    "aulasDadas": 38,
    "aulasPrevistas": "40",
    "alunos": [
        {"matricula": "001", "nota": "7,5", "notaRecuperacao": None, "faltas": "2"},
        {"matricula": "002", "nota": 11, "faltas": 0},  # fora da escala: descartada
        {"matricula": "003", "nota": "-", "notaRecuperacao": "6,0", "faltas": None},
        {"matricula": "999", "nota": 5, "faltas": 1},  # aluno fora da turma
    ],
}

Tratador = Callable[[httpx.Request], httpx.Response]


def portal_falso(chamadas: list[str]) -> Tratador:
    def tratar(request: httpx.Request) -> httpx.Response:
        caminho = request.url.raw_path.decode()
        chamadas.append(caminho)
        if caminho.startswith("/api/periodos-letivos"):
            return httpx.Response(200, json=PERIODOS)
        if caminho.startswith("/api/turmas?"):
            return httpx.Response(200, json=TURMAS)
        if caminho.endswith("/disciplinas"):
            return httpx.Response(200, json=DISCIPLINAS)
        if caminho.endswith("/alunos"):
            return httpx.Response(200, json=ALUNOS)
        if "/diario" in caminho:
            return httpx.Response(200, json=DIARIO)
        return httpx.Response(404)

    return tratar


async def _dormir(_s: float) -> None:
    return None


def coletor_com(tratador: Tratador, *, tentativas: int = 3) -> PlaywrightSigeCollector:
    config = ConfigColetor(base_url=BASE, intervalo_requisicoes_s=0, max_tentativas=tentativas)
    fonte = FonteApiHttpx.criar(
        BASE,
        httpx.Cookies(),
        SELETORES,
        config,
        LimitadorRequisicoes(0),
        transport=httpx.MockTransport(tratador),
        dormir=_dormir,
    )
    return PlaywrightSigeCollector(config, fonte=fonte)


async def _sem_progresso(_d: str, _f: float) -> None:
    return None


def test_parsing_tolerante() -> None:
    assert parsing.numero_br("7,5") == 7.5
    assert parsing.numero_br("1.234,5") == 1234.5
    assert parsing.numero_br("8,00 (R)") == 8.0
    assert parsing.numero_br(6) == 6.0
    assert parsing.numero_br("-") is None
    assert parsing.numero_br("abc") is None
    assert parsing.numero_br(True) is None
    assert parsing.inteiro("3º Bimestre") == 3
    assert parsing.inteiro(2.0) == 2
    assert parsing.inteiro("") is None
    assert parsing.data("2026-02-02T10:00:00") == date(2026, 2, 2)
    assert parsing.data("31/12/2026") == date(2026, 12, 31)
    assert parsing.data("ontem") is None
    assert parsing.booleano("Sim") is True
    assert parsing.booleano("não") is False
    assert parsing.booleano("talvez") is None
    assert parsing.extrair_caminho({"a": {"b": [{"c": 1}]}}, "a.b.0.c") == 1
    assert parsing.extrair_caminho({"a": [1]}, "a.5") is None
    assert parsing.texto("  Ana   Maria ") == "Ana Maria"
    with pytest.raises(ErroColetor, match="nome"):
        parsing.obrigatorio("  ", "nome", "alunos")


def test_normalizacao_de_situacao() -> None:
    assert SELETORES.normalizar_situacao("Transferido") == "transferida"
    assert SELETORES.normalizar_situacao("MATRICULADO") == "ativa"
    assert SELETORES.normalizar_situacao("Evadido") == "abandono"
    assert SELETORES.normalizar_situacao(None) == "ativa"
    assert SELETORES.normalizar_situacao("Sei lá") is None


async def test_coleta_completa_via_api_mapeada() -> None:
    chamadas: list[str] = []
    coletor = coletor_com(portal_falso(chamadas))
    periodos = await coletor.listar_periodos(2026)
    assert [(p.codigo_sige, p.ordem, p.encerrado) for p in periodos] == [
        ("P1", 1, True),
        ("P2", 2, False),
    ]
    assert periodos[0].data_inicio == date(2026, 2, 2)
    assert periodos[0].data_fim == date(2026, 4, 6)

    turmas = await coletor.listar_turmas(2026)
    assert turmas[0].codigo_sige == "T 1/A"
    assert turmas[0].curso is not None and turmas[0].curso.nome == "Ensino Médio"
    assert turmas[0].serie == "1ª série"

    pacote = await coletor.coletar_turma(turmas[0], periodos[:1], _sem_progresso)
    # Identificadores com espaço e barra são codificados na URL.
    assert any(c.startswith("/api/turmas/T%201%2FA/disciplinas/MAT/diario") for c in chamadas)
    assert pacote.disciplinas[0].carga_horaria_anual == 160
    assert pacote.disciplinas[0].professor_nome == "Prof. Ana"
    alunos = {a.matricula_sige: a for a in pacote.alunos}
    assert alunos["002"].situacao == "transferida"
    assert alunos["002"].responsavel_nome == "Maria Dois"
    assert alunos["003"].situacao == "ativa"
    registros = {r.matricula_sige: r for r in pacote.registros}
    assert set(registros) == {"001", "002", "003"}
    assert registros["001"].nota == 7.5 and registros["001"].faltas == 2
    assert registros["001"].aulas_dadas == 38 and registros["001"].aulas_previstas == 40
    assert registros["002"].nota is None  # 11 está fora da escala
    assert registros["003"].nota is None and registros["003"].nota_recuperacao == 6.0
    avisos = " | ".join(pacote.avisos)
    assert "Situação Estranha" in avisos
    assert "fora da escala" in avisos
    assert "fora da lista da turma" in avisos
    await coletor.fechar()


def _resposta_fixa(resposta: httpx.Response, contador: list[int]) -> Tratador:
    def tratar(_request: httpx.Request) -> httpx.Response:
        contador.append(1)
        return resposta

    return tratar


@pytest.mark.parametrize(
    "resposta",
    [
        httpx.Response(401),
        httpx.Response(403),
        httpx.Response(302, headers={"location": "https://sige.exemplo.test/login?expirou"}),
        httpx.Response(
            200,
            headers={"content-type": "text/html"},
            text='<form><input type="password" name="senha"></form>',
        ),
    ],
)
async def test_sessao_expirada_e_detectada(resposta: httpx.Response) -> None:
    contador: list[int] = []
    with pytest.raises(SessaoExpiradaError):
        await coletor_com(_resposta_fixa(resposta, contador)).listar_periodos(2026)
    assert len(contador) == 1  # não insiste com sessão inválida


@pytest.mark.parametrize(
    ("resposta", "trecho"),
    [
        (httpx.Response(404), "HTTP 404"),
        (
            httpx.Response(200, headers={"content-type": "text/html"}, text="<p>oi</p>"),
            "não é JSON",
        ),
        (httpx.Response(200, json={"itens": []}), "formato inesperado"),
    ],
)
async def test_erros_definitivos_nao_sao_repetidos(resposta: httpx.Response, trecho: str) -> None:
    contador: list[int] = []
    with pytest.raises(ErroColetor, match=trecho):
        await coletor_com(_resposta_fixa(resposta, contador)).listar_periodos(2026)
    assert len(contador) == 1


async def test_instabilidade_temporaria_e_repetida_ate_dar_certo() -> None:
    respostas: list[httpx.Response | Exception] = [
        httpx.Response(503),
        httpx.ReadTimeout("lento"),
        httpx.Response(200, json=PERIODOS),
    ]

    def tratar(request: httpx.Request) -> httpx.Response:
        proxima = respostas.pop(0)
        if isinstance(proxima, Exception):
            raise proxima
        return proxima

    periodos = await coletor_com(tratar).listar_periodos(2026)
    assert len(periodos) == 2 and not respostas


async def test_desiste_apos_esgotar_tentativas() -> None:
    contador: list[int] = []
    with pytest.raises(ErroComunicacaoSige, match="Desistimos após 3 tentativas"):
        await coletor_com(_resposta_fixa(httpx.Response(429), contador)).listar_periodos(2026)
    assert len(contador) == 3


async def test_sem_url_configurada_falha_com_mensagem_amigavel() -> None:
    credenciais = CredenciaisSige("u", "s")
    coletor = PlaywrightSigeCollector(ConfigColetor(base_url="[URL_DO_SIGE]"))
    with pytest.raises(ErroConfiguracaoColetor, match="URL do SIGE"):
        await coletor.autenticar(credenciais)
    assert credenciais.descartadas


async def test_sem_login_nao_ha_sessao() -> None:
    coletor = PlaywrightSigeCollector(CONFIG)
    with pytest.raises(SessaoExpiradaError):
        await coletor.coletar_turma(
            TurmaColetada(codigo_sige="X", nome="X", ano_letivo=2026), [], _sem_progresso
        )
