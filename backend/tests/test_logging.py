import logging

import pytest

from app.core.logging import FiltroDadosSensiveis, mascarar_dados_sensiveis
from app.services.audit import remover_chaves_sensiveis


@pytest.mark.parametrize(
    ("entrada", "proibido"),
    [
        ("login SIGE usuario=prof senha=Segredo123", "Segredo123"),
        ('payload {"password": "abc12345"}', "abc12345"),
        ("header Authorization: Bearer eyJhbGciOi.xyz", "eyJhbGciOi"),
        ("cookie=JSESSIONID123ABC; path=/", "JSESSIONID123ABC"),
        ("token: t0k3n-valor", "t0k3n-valor"),
    ],
)
def test_mascaramento_remove_valores_sensiveis(entrada, proibido):
    saida = mascarar_dados_sensiveis(entrada)
    assert proibido not in saida
    assert "***" in saida


def test_mascaramento_preserva_texto_comum():
    texto = "Sincronizando turma 3A — disciplina Matemática (45%)"
    assert mascarar_dados_sensiveis(texto) == texto


def test_filtro_de_logging_mascara_argumentos(caplog):
    logger = logging.getLogger("teste.mascaramento")
    logger.addFilter(FiltroDadosSensiveis())
    with caplog.at_level(logging.INFO, logger="teste.mascaramento"):
        logger.info("credenciais recebidas senha=%s", "MinhaSenhaSIGE1")
    assert "MinhaSenhaSIGE1" not in caplog.text
    assert "senha=***" in caplog.text


def test_auditoria_descarta_chaves_sensiveis():
    detalhes = {
        "turmas": ["3A"],
        "senha": "x",
        "sige": {"usuario": "prof", "Password": "y", "cookies": ["z"]},
        "lista": [{"access_token": "t", "periodo": 2}],
    }
    limpo = remover_chaves_sensiveis(detalhes)
    assert limpo == {"turmas": ["3A"], "sige": {"usuario": "prof"}, "lista": [{"periodo": 2}]}
