"""Primitivas de segurança da plataforma: hash de senhas (Argon2id), JWT e validações."""

from __future__ import annotations

import re
import secrets
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher()  # Argon2id com parâmetros recomendados pela biblioteca

SENHA_TAMANHO_MINIMO = 10
SENHA_TAMANHO_MAXIMO = 128  # evita DoS com entradas gigantes no hash

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-']+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+$")


class SenhaFracaError(ValueError):
    """A senha não atende à política mínima."""


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@lru_cache
def dummy_password_hash() -> str:
    """Hash descartável para igualar o tempo de resposta quando o usuário não existe."""
    return _hasher.hash("senha-inexistente-para-tempo-constante")


def validar_forca_senha(password: str) -> None:
    """Política mínima: 10–128 caracteres, ao menos uma letra e um dígito."""
    problemas: list[str] = []
    if len(password) < SENHA_TAMANHO_MINIMO:
        problemas.append(f"ter ao menos {SENHA_TAMANHO_MINIMO} caracteres")
    if len(password) > SENHA_TAMANHO_MAXIMO:
        problemas.append(f"ter no máximo {SENHA_TAMANHO_MAXIMO} caracteres")
    if not re.search(r"[A-Za-zÀ-ÿ]", password):
        problemas.append("conter ao menos uma letra")
    if not re.search(r"\d", password):
        problemas.append("conter ao menos um número")
    if problemas:
        raise SenhaFracaError("A senha deve " + ", ".join(problemas) + ".")


def normalizar_email(email: str) -> str:
    """Normaliza (trim + minúsculas) e valida o formato básico do e-mail.

    Aceita domínios internos como `escola.local`, comuns em redes escolares.
    """
    normalizado = email.strip().lower()
    if len(normalizado) > 254 or not _EMAIL_RE.fullmatch(normalizado):
        raise ValueError("E-mail inválido.")
    return normalizado


# ---------------------------------------------------------------------------- JWT
class TokenInvalidoError(Exception):
    """Token ausente, malformado, adulterado ou expirado."""


def criar_token_acesso(
    *,
    usuario_id: int,
    perfil: str,
    token_version: int,
    segredo: str,
    algoritmo: str,
    expira_em_minutos: int,
    agora: datetime | None = None,
) -> tuple[str, int]:
    """Emite um JWT de acesso. Retorna (token, validade em segundos).

    `ver` carrega a versão do token do usuário: trocar a senha ou desativar a conta
    incrementa a versão no banco e invalida todos os tokens emitidos antes.
    """
    agora = agora or datetime.now(UTC)
    expira = agora + timedelta(minutes=expira_em_minutos)
    payload: dict[str, Any] = {
        "sub": str(usuario_id),
        "perfil": perfil,
        "ver": token_version,
        "iat": int(agora.timestamp()),
        "exp": int(expira.timestamp()),
        "jti": secrets.token_hex(8),
        "typ": "access",
    }
    return jwt.encode(payload, segredo, algorithm=algoritmo), expira_em_minutos * 60


def decodificar_token(token: str, *, segredo: str, algoritmo: str) -> dict[str, Any]:
    try:
        dados: dict[str, Any] = jwt.decode(
            token,
            segredo,
            algorithms=[algoritmo],
            options={"require": ["exp", "iat", "sub"]},
        )
    except jwt.ExpiredSignatureError:
        raise TokenInvalidoError("Token expirado.") from None
    except jwt.InvalidTokenError:
        raise TokenInvalidoError("Token inválido.") from None
    if dados.get("typ") != "access" or not isinstance(dados.get("ver"), int):
        raise TokenInvalidoError("Token inválido.")
    return dados
