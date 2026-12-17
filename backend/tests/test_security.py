import pytest

from app.core.security import (
    SenhaFracaError,
    hash_password,
    normalizar_email,
    password_needs_rehash,
    validar_forca_senha,
    verify_password,
)


def test_hash_e_verificacao_de_senha():
    senha = "Conselho2026seguro"
    h = hash_password(senha)
    assert h != senha
    assert h.startswith("$argon2id$")
    assert verify_password(senha, h)
    assert not verify_password("outra-senha-123", h)
    assert not password_needs_rehash(h)


def test_hash_invalido_nao_explode():
    assert not verify_password("qualquer", "isto-nao-e-um-hash")


def test_hashes_usam_sal_aleatorio():
    assert hash_password("MesmaSenha123") != hash_password("MesmaSenha123")


@pytest.mark.parametrize(
    "senha",
    ["curta1", "semnumeroalgum", "1234567890123", "a" * 120 + "1" * 10],
)
def test_politica_de_senha_rejeita_senhas_fracas(senha):
    with pytest.raises(SenhaFracaError):
        validar_forca_senha(senha)


def test_politica_de_senha_aceita_senha_valida():
    validar_forca_senha("Coordenacao2026")


@pytest.mark.parametrize(
    ("entrada", "esperado"),
    [
        ("  Admin@Escola.Local ", "admin@escola.local"),
        ("maria.souza@escola.ce.gov.br", "maria.souza@escola.ce.gov.br"),
    ],
)
def test_normalizar_email(entrada, esperado):
    assert normalizar_email(entrada) == esperado


@pytest.mark.parametrize("email", ["sem-arroba", "a@b", "a b@escola.local", ""])
def test_normalizar_email_invalido(email):
    with pytest.raises(ValueError):
        normalizar_email(email)
