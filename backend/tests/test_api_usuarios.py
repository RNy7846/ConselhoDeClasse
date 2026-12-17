from __future__ import annotations

from typing import Any

from sqlalchemy import select

from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria, PerfilUsuario
from tests.conftest import Api, Catalogo


def _novo(email: str, perfil: str, escopos: list[dict[str, Any]], **extra: Any) -> dict[str, Any]:
    return {
        "email": email,
        "nome": "Pessoa Teste",
        "perfil": perfil,
        "senha_inicial": "SenhaInicial2026",
        "escopos": escopos,
        **extra,
    }


async def test_gestao_cria_professor_com_vinculos(api: Api, catalogo: Catalogo) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    payload = _novo(
        "Prof@Escola.local",
        "professor",
        [
            {"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat},
            {"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat},  # duplicado
        ],
    )
    r = await api.client.post("/api/usuarios", headers=gestor, json=payload)
    assert r.status_code == 201, r.text
    corpo = r.json()
    assert corpo["email"] == "prof@escola.local"
    assert corpo["deve_trocar_senha"] is True
    assert len(corpo["escopos"]) == 1
    assert corpo["escopos"][0]["turma_nome"] == "Turma A1"
    assert corpo["escopos"][0]["disciplina_nome"] == "Matemática"
    assert "SenhaInicial2026" not in r.text

    async with api.sm() as s:
        log = await s.scalar(select(AuditLog).where(AuditLog.acao == AcaoAuditoria.USUARIO_CRIADO))
    assert log is not None and "SenhaInicial2026" not in str(log.detalhes)

    duplicado = await api.client.post("/api/usuarios", headers=gestor, json=payload)
    assert duplicado.status_code == 409


async def test_regras_de_escopo_por_perfil(api: Api, catalogo: Catalogo) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    casos = [
        _novo("p1@escola.local", "professor", [{"turma_id": catalogo.turma_a1}]),
        _novo("p2@escola.local", "professor", []),
        _novo("p3@escola.local", "professor", [{"curso_id": catalogo.curso_a}]),
        # LP não é ofertada na turma A2
        _novo(
            "p4@escola.local",
            "professor",
            [{"turma_id": catalogo.turma_a2, "disciplina_id": catalogo.lp}],
        ),
        _novo("p5@escola.local", "professor", [{"turma_id": 999, "disciplina_id": catalogo.mat}]),
        _novo("g1@escola.local", "gestao", [{"curso_id": catalogo.curso_a}]),
        _novo("c1@escola.local", "coordenacao", [{"disciplina_id": catalogo.mat}]),
        _novo(
            "c2@escola.local",
            "coordenacao",
            [{"curso_id": catalogo.curso_a, "turma_id": catalogo.turma_a1}],
        ),
    ]
    for payload in casos:
        r = await api.client.post("/api/usuarios", headers=gestor, json=payload)
        assert r.status_code == 422, (payload["email"], r.text)
        assert r.json()["codigo"] == "escopo_invalido"

    ok = await api.client.post(
        "/api/usuarios",
        headers=gestor,
        json=_novo("coord@escola.local", "coordenacao", [{"curso_id": catalogo.curso_a}]),
    )
    assert ok.status_code == 201


async def test_senha_inicial_fraca_e_rejeitada(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    r = await api.client.post(
        "/api/usuarios",
        headers=gestor,
        json={**_novo("x@escola.local", "gestao", []), "senha_inicial": "apenasletras"},
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "senha_fraca"
    assert "apenasletras" not in r.text


async def test_somente_gestao_administra_usuarios(api: Api, catalogo: Catalogo) -> None:
    coord = await api.novo_usuario_logado(
        "coord@escola.local", PerfilUsuario.COORDENACAO, escopos=[{"curso_id": catalogo.curso_a}]
    )
    assert (await api.client.get("/api/usuarios", headers=coord)).status_code == 403
    r = await api.client.post(
        "/api/usuarios", headers=coord, json=_novo("x@escola.local", "gestao", [])
    )
    assert r.status_code == 403
    assert r.json()["codigo"] == "sem_permissao"


async def test_alterar_perfil_encerra_sessoes(api: Api, catalogo: Catalogo) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    prof_id = await api.criar_usuario(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat}],
    )
    prof = await api.login("prof@escola.local")

    # Mudar para coordenação mantendo os vínculos (válidos para coordenação também).
    r = await api.client.patch(
        f"/api/usuarios/{prof_id}", headers=gestor, json={"perfil": "coordenacao"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["perfil"] == "coordenacao"
    assert (await api.client.get("/api/auth/me", headers=prof)).status_code == 401

    # Promover a gestão remove os vínculos.
    r = await api.client.patch(
        f"/api/usuarios/{prof_id}", headers=gestor, json={"perfil": "gestao"}
    )
    assert r.status_code == 200
    assert r.json()["escopos"] == []

    lista = await api.client.get("/api/usuarios", headers=gestor)
    assert {u["email"] for u in lista.json()} == {"gestor@escola.local", "prof@escola.local"}


async def test_nao_remove_o_ultimo_gestor(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    me = (await api.client.get("/api/auth/me", headers=gestor)).json()
    for mudanca in ({"is_active": False}, {"perfil": "professor"}):
        r = await api.client.patch(f"/api/usuarios/{me['id']}", headers=gestor, json=mudanca)
        assert r.status_code == 409
        assert r.json()["codigo"] == "ultimo_gestor"

    outro_id = await api.criar_usuario("gestor2@escola.local")
    r = await api.client.patch(
        f"/api/usuarios/{outro_id}", headers=gestor, json={"is_active": False}
    )
    assert r.status_code == 200
    async with api.sm() as s:
        log = await s.scalar(
            select(AuditLog).where(AuditLog.acao == AcaoAuditoria.USUARIO_DESATIVADO)
        )
    assert log is not None and log.recurso_id == str(outro_id)


async def test_redefinir_senha_e_escopos(api: Api, catalogo: Catalogo) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    prof_id = await api.criar_usuario(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat}],
    )
    prof = await api.login("prof@escola.local")

    r = await api.client.put(
        f"/api/usuarios/{prof_id}/escopos",
        headers=gestor,
        json={"escopos": [{"turma_id": catalogo.turma_b1, "disciplina_id": catalogo.lp}]},
    )
    assert r.status_code == 200
    assert [e["turma_nome"] for e in r.json()["escopos"]] == ["Turma B1"]

    r = await api.client.post(
        f"/api/usuarios/{prof_id}/redefinir-senha",
        headers=gestor,
        json={"nova_senha": "Provisoria2026"},
    )
    assert r.status_code == 200
    assert r.json()["deve_trocar_senha"] is True
    assert (await api.client.get("/api/auth/me", headers=prof)).status_code == 401
    assert await api.login("prof@escola.local", "Provisoria2026")

    assert (
        await api.client.patch("/api/usuarios/9999", headers=gestor, json={"nome": "X Y"})
    ).status_code == 404
