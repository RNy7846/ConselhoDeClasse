from __future__ import annotations

import pytest

from app.core.rate_limit import LimitadorLogin, LimitadorTentativas
from scraper.errors import ErroColetor, ErroTransitorio
from scraper.throttle import LimitadorRequisicoes, com_retry


class Relogio:
    def __init__(self) -> None:
        self.agora = 100.0
        self.esperas: list[float] = []

    def __call__(self) -> float:
        return self.agora

    async def dormir(self, segundos: float) -> None:
        self.esperas.append(segundos)
        self.agora += segundos


async def test_limitador_garante_intervalo_minimo() -> None:
    relogio = Relogio()
    limitador = LimitadorRequisicoes(1.0, relogio=relogio, dormir=relogio.dormir)
    await limitador.aguardar()
    await limitador.aguardar()
    relogio.agora += 0.4
    await limitador.aguardar()
    relogio.agora += 5
    await limitador.aguardar()
    assert relogio.esperas == pytest.approx([0.0, 1.0, 0.6, 0.0])


async def test_retry_com_backoff_exponencial() -> None:
    relogio = Relogio()
    chamadas = 0

    async def operacao() -> str:
        nonlocal chamadas
        chamadas += 1
        if chamadas <= 3:
            raise ErroTransitorio("instável")
        return "ok"

    resultado = await com_retry(
        operacao,
        tentativas=4,
        backoff_base_s=2.0,
        retentavel=lambda e: isinstance(e, ErroTransitorio),
        dormir=relogio.dormir,
        aleatorio=lambda: 1.0,
    )
    assert resultado == "ok"
    assert chamadas == 4
    assert relogio.esperas == [2.0, 4.0, 8.0]


async def test_retry_aplica_jitter_e_teto() -> None:
    relogio = Relogio()

    async def falha() -> None:
        raise ErroTransitorio

    with pytest.raises(ErroTransitorio):
        await com_retry(
            falha,
            tentativas=4,
            backoff_base_s=10.0,
            backoff_max_s=15.0,
            retentavel=lambda e: True,
            dormir=relogio.dormir,
            aleatorio=lambda: 0.0,
        )
    assert relogio.esperas == [5.0, 7.5, 7.5]  # metade de min(15, 10·2^n)


async def test_retry_nao_repete_erro_definitivo() -> None:
    relogio = Relogio()
    chamadas = 0

    async def operacao() -> None:
        nonlocal chamadas
        chamadas += 1
        raise ErroColetor("HTTP 404")

    with pytest.raises(ErroColetor):
        await com_retry(
            operacao,
            tentativas=5,
            backoff_base_s=1,
            retentavel=lambda e: isinstance(e, ErroTransitorio),
            dormir=relogio.dormir,
        )
    assert chamadas == 1
    assert relogio.esperas == []


async def test_retry_exige_ao_menos_uma_tentativa() -> None:
    async def operacao() -> None:
        return None

    with pytest.raises(ValueError):
        await com_retry(operacao, tentativas=0, backoff_base_s=1, retentavel=lambda e: True)


def test_limitador_tentativas_bloqueia_e_libera_por_janela() -> None:
    relogio = Relogio()
    limitador = LimitadorTentativas(3, 60, relogio=relogio)
    for _ in range(2):
        limitador.registrar_falha(["a"])
    assert limitador.segundos_bloqueado(["a"]) == 0
    limitador.registrar_falha(["a"])
    assert limitador.segundos_bloqueado(["a"]) == 60
    relogio.agora += 59.5
    assert limitador.segundos_bloqueado(["a"]) == 1
    relogio.agora += 1
    assert limitador.segundos_bloqueado(["a"]) == 0
    assert limitador.segundos_bloqueado(["b"]) == 0


def test_limitador_login_por_email_e_ip() -> None:
    relogio = Relogio()
    limitador = LimitadorLogin(2, 900, max_por_ip=3, relogio=relogio)
    limitador.registrar_falha("x@escola.local", "10.0.0.1")
    limitador.registrar_falha("x@escola.local", "10.0.0.1")
    assert limitador.segundos_bloqueado("x@escola.local", "10.0.0.9") > 0  # bloqueio por e-mail
    assert limitador.segundos_bloqueado("y@escola.local", "10.0.0.1") == 0
    limitador.registrar_falha("z@escola.local", "10.0.0.1")
    assert limitador.segundos_bloqueado("y@escola.local", "10.0.0.1") > 0  # bloqueio por IP
    limitador.registrar_sucesso("x@escola.local")
    assert limitador.segundos_bloqueado("x@escola.local", None) == 0
