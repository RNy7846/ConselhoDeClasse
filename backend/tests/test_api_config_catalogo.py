from __future__ import annotations

from typing import Any

from sqlalchemy import select

from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria, PerfilUsuario
from tests.conftest import Api, Catalogo

CONFIG_VALIDA: dict[str, Any] = {
    "sige_base_url": "https://sige.escola.exemplo/",
    "regime_letivo": "trimestral",
    "numero_periodos": 3,
    "ano_letivo_atual": 2026,
    "media_minima": 5.0,
    "frequencia_minima": 75,
    "frequencia_alerta": 80,
    "queda_brusca_limiar": 2.0,
    "salto_faltas_pp": 15,
    "media_minima_final": 5.0,
    "peso_media_anual": 0.6,
}


async def test_configuracao_padrao_vem_do_env(api: Api) -> None:
    cabecalho = await api.novo_usuario_logado("prof@escola.local", PerfilUsuario.PROFESSOR)
    r = await api.client.get("/api/configuracao", headers=cabecalho)
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["persistida"] is False
    assert corpo["media_minima"] == 6.0
    assert corpo["frequencia_minima"] == 75.0
    assert corpo["ano_letivo_atual"] == 2026


async def test_gestao_atualiza_configuracao_com_auditoria(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    r = await api.client.put("/api/configuracao", headers=gestor, json=CONFIG_VALIDA)
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["persistida"] is True
    assert corpo["sige_base_url"] == "https://sige.escola.exemplo"
    assert corpo["regime_letivo"] == "trimestral"

    async with api.sm() as s:
        log = await s.scalar(
            select(AuditLog).where(AuditLog.acao == AcaoAuditoria.CONFIGURACAO_ALTERADA)
        )
    assert log is not None and log.detalhes is not None
    assert "media_minima" in log.detalhes["alteracoes"]
    assert "frequencia_minima" not in log.detalhes["alteracoes"]  # não mudou


async def test_configuracao_invalida(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    invalidas: list[dict[str, Any]] = [
        {"numero_periodos": 4},  # trimestral tem 3
        {"frequencia_alerta": 70},  # abaixo da mínima
        {"sige_base_url": "sige.escola"},  # sem https://
        {"media_minima": 11},
    ]
    for ajuste in invalidas:
        r = await api.client.put("/api/configuracao", headers=gestor, json=CONFIG_VALIDA | ajuste)
        assert r.status_code == 422, ajuste
        assert r.json()["codigo"] == "validacao"


async def test_coordenacao_nao_altera_configuracao(api: Api, catalogo: Catalogo) -> None:
    coord = await api.novo_usuario_logado(
        "coord@escola.local", PerfilUsuario.COORDENACAO, escopos=[{"curso_id": catalogo.curso_a}]
    )
    r = await api.client.put("/api/configuracao", headers=coord, json=CONFIG_VALIDA)
    assert r.status_code == 403


async def _nomes_turmas(api: Api, cabecalho: dict[str, str]) -> set[str]:
    r = await api.client.get("/api/catalogo/turmas", headers=cabecalho)
    assert r.status_code == 200
    return {t["nome"] for t in r.json()}


async def test_catalogo_respeita_escopo(api: Api, catalogo: Catalogo) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    coord = await api.novo_usuario_logado(
        "coord@escola.local", PerfilUsuario.COORDENACAO, escopos=[{"curso_id": catalogo.curso_a}]
    )
    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat}],
    )
    assert await _nomes_turmas(api, gestor) == {"Turma A1", "Turma A2", "Turma B1"}
    assert await _nomes_turmas(api, coord) == {"Turma A1", "Turma A2"}
    assert await _nomes_turmas(api, prof) == {"Turma A1"}

    r = await api.client.get(
        "/api/catalogo/disciplinas", headers=prof, params={"turma_id": catalogo.turma_a1}
    )
    assert [d["nome"] for d in r.json()] == ["Matemática"]
    r = await api.client.get("/api/catalogo/disciplinas", headers=prof)
    assert [d["nome"] for d in r.json()] == ["Matemática"]
    r = await api.client.get(
        "/api/catalogo/disciplinas", headers=prof, params={"turma_id": catalogo.turma_b1}
    )
    assert r.status_code == 403

    r = await api.client.get(
        "/api/catalogo/disciplinas", headers=coord, params={"turma_id": catalogo.turma_a1}
    )
    assert {d["nome"] for d in r.json()} == {"Matemática", "Língua Portuguesa"}
    r = await api.client.get("/api/catalogo/disciplinas", headers=coord)
    assert {d["nome"] for d in r.json()} == {"Matemática", "Língua Portuguesa"}

    assert (await api.client.get("/api/catalogo/anos", headers=prof)).json() == [2026]
    cursos = (await api.client.get("/api/catalogo/cursos", headers=gestor)).json()
    assert [c["nome"] for c in cursos] == ["Curso A", "Curso B"]
