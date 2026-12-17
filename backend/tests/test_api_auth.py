from __future__ import annotations

from sqlalchemy import select

from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria, PerfilUsuario
from tests.conftest import SENHA_PADRAO, Api


async def test_health_e_cabecalhos_de_seguranca(api: Api) -> None:
    resposta = await api.client.get("/api/health")
    assert resposta.status_code == 200
    assert resposta.json()["status"] == "ok"
    assert resposta.headers["x-content-type-options"] == "nosniff"
    assert resposta.headers["x-frame-options"] == "DENY"
    assert resposta.headers["cache-control"] == "no-store"


async def test_login_e_me(api: Api) -> None:
    await api.criar_usuario("gestor@escola.local")
    resposta = await api.client.post(
        "/api/auth/login", json={"email": "  GESTOR@escola.local ", "senha": SENHA_PADRAO}
    )
    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["token_type"] == "bearer"
    assert corpo["expires_in"] == api.settings.access_token_expire_minutes * 60
    assert corpo["usuario"]["perfil"] == "gestao"
    assert "password_hash" not in resposta.text

    me = await api.client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {corpo['access_token']}"}
    )
    assert me.status_code == 200
    assert me.json()["email"] == "gestor@escola.local"
    assert me.json()["ultimo_login_em"] is not None


async def test_login_invalido_nao_revela_se_email_existe(api: Api) -> None:
    await api.criar_usuario("gestor@escola.local")
    errada = await api.client.post(
        "/api/auth/login", json={"email": "gestor@escola.local", "senha": "OutraSenha999"}
    )
    inexistente = await api.client.post(
        "/api/auth/login", json={"email": "ninguem@escola.local", "senha": "OutraSenha999"}
    )
    assert errada.status_code == inexistente.status_code == 401
    assert errada.json() == inexistente.json()
    assert errada.json()["codigo"] == "credenciais_invalidas"

    async with api.sm() as s:
        falhas = (
            await s.scalars(select(AuditLog).where(AuditLog.acao == AcaoAuditoria.LOGIN_FALHA))
        ).all()
    assert len(falhas) == 2
    assert all("OutraSenha999" not in str(f.detalhes) for f in falhas)


async def test_bloqueio_apos_muitas_tentativas(api: Api) -> None:
    await api.criar_usuario("gestor@escola.local")
    for _ in range(api.settings.login_max_tentativas):
        r = await api.client.post(
            "/api/auth/login", json={"email": "gestor@escola.local", "senha": "Errada12345"}
        )
        assert r.status_code == 401
    bloqueado = await api.client.post(
        "/api/auth/login", json={"email": "gestor@escola.local", "senha": SENHA_PADRAO}
    )
    assert bloqueado.status_code == 429
    assert bloqueado.json()["codigo"] == "muitas_tentativas"
    assert int(bloqueado.headers["retry-after"]) > 0


async def test_usuario_inativo_nao_entra(api: Api) -> None:
    await api.criar_usuario("prof@escola.local", PerfilUsuario.PROFESSOR)
    cabecalho = await api.login("prof@escola.local")
    async with api.sm() as s:
        from app.models.user import User

        usuario = await s.scalar(select(User).where(User.email == "prof@escola.local"))
        assert usuario is not None
        usuario.is_active = False
        await s.commit()
    assert (await api.client.get("/api/auth/me", headers=cabecalho)).status_code == 401
    r = await api.client.post(
        "/api/auth/login", json={"email": "prof@escola.local", "senha": SENHA_PADRAO}
    )
    assert r.status_code == 401


async def test_tokens_invalidos(api: Api) -> None:
    assert (await api.client.get("/api/auth/me")).status_code == 401
    for token in ("abc", "a.b.c"):
        r = await api.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 401
        assert r.json()["codigo"] == "nao_autenticado"
    cabecalho = await api.novo_usuario_logado("gestor@escola.local")
    adulterado = cabecalho["Authorization"][:-3] + "AAA"
    r = await api.client.get("/api/auth/me", headers={"Authorization": adulterado})
    assert r.status_code == 401


async def test_troca_de_senha_obrigatoria(api: Api) -> None:
    cabecalho = await api.novo_usuario_logado(
        "novo@escola.local", PerfilUsuario.COORDENACAO, deve_trocar_senha=True
    )
    assert (await api.client.get("/api/auth/me", headers=cabecalho)).status_code == 200
    bloqueado = await api.client.get("/api/catalogo/turmas", headers=cabecalho)
    assert bloqueado.status_code == 403
    assert bloqueado.json()["codigo"] == "troca_senha_obrigatoria"

    errada = await api.client.post(
        "/api/auth/trocar-senha",
        headers=cabecalho,
        json={"senha_atual": "NaoEhEssa123", "nova_senha": "NovaSenha2026"},
    )
    assert errada.status_code == 400
    fraca = await api.client.post(
        "/api/auth/trocar-senha",
        headers=cabecalho,
        json={"senha_atual": SENHA_PADRAO, "nova_senha": "curta"},
    )
    assert fraca.status_code == 422
    assert fraca.json()["codigo"] == "senha_fraca"

    ok = await api.client.post(
        "/api/auth/trocar-senha",
        headers=cabecalho,
        json={"senha_atual": SENHA_PADRAO, "nova_senha": "NovaSenha2026"},
    )
    assert ok.status_code == 200
    assert ok.json()["usuario"]["deve_trocar_senha"] is False
    novo = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    assert (await api.client.get("/api/catalogo/turmas", headers=novo)).status_code == 200
    # O token antigo deixa de valer (token_version incrementado).
    assert (await api.client.get("/api/auth/me", headers=cabecalho)).status_code == 401
    assert (await api.login("novo@escola.local", "NovaSenha2026"))["Authorization"]


async def test_erro_de_validacao_nao_ecoa_senha(api: Api) -> None:
    senha_longa = "SegredoQueNaoPodeVazar" * 10
    r = await api.client.post(
        "/api/auth/login", json={"email": "x@escola.local", "senha": senha_longa}
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "validacao"
    assert r.json()["erros"][0]["campo"] == "senha"
    assert "SegredoQueNaoPodeVazar" not in r.text
