"""Seed inicial: configuração institucional + usuário administrador (perfil `gestao`).

Idempotente: pode ser executado várias vezes sem duplicar dados.

Uso (a partir da pasta `backend/`, após `alembic upgrade head`):

    python -m app.cli.seed
    python -m app.cli.seed --email coordenacao@escola.local --nome "Maria Souza"
    python -m app.cli.seed --redefinir-senha
    python -m app.cli.seed --nao-interativo      # scripts/CI: nunca abre prompt

Origem da senha (nesta ordem): variável SEED_ADMIN_PASSWORD > prompt oculto no terminal >
senha aleatória exibida UMA única vez (com troca obrigatória no primeiro acesso).
"""

from __future__ import annotations

import argparse
import asyncio
import secrets
import string
import sys
from collections.abc import Callable
from dataclasses import dataclass
from getpass import getpass

from sqlalchemy import inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.security import (
    SenhaFracaError,
    hash_password,
    normalizar_email,
    validar_forca_senha,
)
from app.db.session import get_engine, get_sessionmaker
from app.models.enums import AcaoAuditoria, PerfilUsuario, RegimeLetivo
from app.models.settings import ConfiguracaoInstitucional
from app.models.user import User
from app.services.audit import registrar_auditoria
from app.services.configuracao import url_sige_configurada

ORIGEM = "sistema:seed"

# (senha, foi_gerada_automaticamente)
ObterSenha = Callable[[], tuple[str, bool]]


class BancoNaoMigradoError(RuntimeError):
    pass


@dataclass
class ResultadoSeed:
    configuracao_criada: bool
    admin_email: str
    admin_criado: bool
    senha_redefinida: bool
    senha_gerada: str | None = None


async def garantir_configuracao(session: AsyncSession, settings: Settings) -> bool:
    """Cria o registro único de configuração a partir do .env, se ainda não existir."""
    if await session.get(ConfiguracaoInstitucional, 1) is not None:
        return False
    session.add(
        ConfiguracaoInstitucional(
            id=1,
            nome_instituicao=settings.nome_instituicao.strip() or None,
            sige_base_url=url_sige_configurada(settings.sige_base_url),
            regime_letivo=RegimeLetivo(settings.regime_letivo),
            numero_periodos=settings.numero_periodos,
            ano_letivo_atual=settings.ano_letivo_atual,
            media_minima=settings.media_minima,
            frequencia_minima=settings.frequencia_minima,
            frequencia_alerta=settings.frequencia_alerta,
            queda_brusca_limiar=settings.queda_brusca_limiar,
            salto_faltas_pp=settings.salto_faltas_pp,
            media_minima_final=settings.media_minima_final,
            peso_media_anual=settings.peso_media_anual,
        )
    )
    registrar_auditoria(
        session,
        acao=AcaoAuditoria.CONFIGURACAO_ALTERADA,
        usuario_email=ORIGEM,
        recurso_tipo="configuracao_institucional",
        recurso_id=1,
        detalhes={"operacao": "criacao", "origem": "seed"},
    )
    return True


async def garantir_admin(
    session: AsyncSession,
    *,
    email: str,
    nome: str,
    obter_senha: ObterSenha,
    redefinir_senha: bool = False,
) -> ResultadoSeed:
    """Cria o administrador se não existir. A senha só é solicitada quando necessária."""
    email = normalizar_email(email)
    nome = nome.strip()
    if not nome:
        raise ValueError("O nome do administrador não pode ser vazio.")

    usuario = await session.scalar(select(User).where(User.email == email))
    if usuario is not None and not redefinir_senha:
        return ResultadoSeed(False, email, admin_criado=False, senha_redefinida=False)

    senha, gerada = obter_senha()
    validar_forca_senha(senha)

    if usuario is None:
        usuario = User(
            email=email,
            nome=nome,
            password_hash=hash_password(senha),
            perfil=PerfilUsuario.GESTAO,
            is_active=True,
            deve_trocar_senha=gerada,
        )
        session.add(usuario)
        await session.flush()
        registrar_auditoria(
            session,
            acao=AcaoAuditoria.USUARIO_CRIADO,
            usuario_email=ORIGEM,
            recurso_tipo="usuario",
            recurso_id=usuario.id,
            detalhes={"perfil": PerfilUsuario.GESTAO.value, "origem": "seed"},
        )
        criado = True
    else:
        usuario.password_hash = hash_password(senha)
        usuario.deve_trocar_senha = gerada
        usuario.token_version += 1  # derruba sessões abertas com a senha antiga
        usuario.is_active = True
        registrar_auditoria(
            session,
            acao=AcaoAuditoria.SENHA_ALTERADA,
            usuario_email=ORIGEM,
            recurso_tipo="usuario",
            recurso_id=usuario.id,
            detalhes={"origem": "seed"},
        )
        criado = False

    return ResultadoSeed(
        configuracao_criada=False,
        admin_email=email,
        admin_criado=criado,
        senha_redefinida=not criado,
        senha_gerada=senha if gerada else None,
    )


def gerar_senha_aleatoria(tamanho: int = 16) -> str:
    alfabeto = string.ascii_letters + string.digits
    while True:
        senha = "".join(secrets.choice(alfabeto) for _ in range(tamanho))
        if any(c.isalpha() for c in senha) and any(c.isdigit() for c in senha):
            return senha


def terminal_interativo() -> bool:
    """Há um humano num terminal capaz de responder ao prompt de senha?

    No Windows, `isatty()` também é verdadeiro para o dispositivo NUL (`< /dev/null`), e o
    `getpass` lê direto do console: em execução automatizada o prompt travaria para sempre.
    Por isso confirmamos que a entrada padrão é de fato um console (GetConsoleMode).
    """
    if sys.stdin is None or not sys.stdin.isatty():
        return False
    if sys.platform == "win32":
        import ctypes
        import msvcrt
        from ctypes import wintypes

        handle = msvcrt.get_osfhandle(sys.stdin.fileno())
        modo = wintypes.DWORD()
        return bool(ctypes.windll.kernel32.GetConsoleMode(handle, ctypes.byref(modo)))
    return True


def _obter_senha_cli(settings: Settings, *, interativo: bool) -> tuple[str, bool]:
    if settings.seed_admin_password and settings.seed_admin_password.get_secret_value():
        return settings.seed_admin_password.get_secret_value(), False
    if interativo:
        for _ in range(3):
            senha = getpass("Senha do administrador: ")
            if senha != getpass("Confirme a senha: "):
                print("As senhas não conferem. Tente novamente.")
                continue
            try:
                validar_forca_senha(senha)
            except SenhaFracaError as exc:
                print(exc)
                continue
            return senha, False
        raise SystemExit("Não foi possível definir a senha após 3 tentativas.")
    return gerar_senha_aleatoria(), True


async def _verificar_migracao(session: AsyncSession) -> None:
    conexao = await session.connection()
    existe = await conexao.run_sync(lambda c: inspect(c).has_table("usuarios"))
    if not existe:
        raise BancoNaoMigradoError


async def executar_seed(
    session: AsyncSession,
    settings: Settings,
    *,
    email: str,
    nome: str,
    obter_senha: ObterSenha,
    redefinir_senha: bool = False,
) -> ResultadoSeed:
    await _verificar_migracao(session)
    config_criada = await garantir_configuracao(session, settings)
    resultado = await garantir_admin(
        session, email=email, nome=nome, obter_senha=obter_senha, redefinir_senha=redefinir_senha
    )
    resultado.configuracao_criada = config_criada
    await session.commit()
    return resultado


async def _main_async(args: argparse.Namespace, settings: Settings) -> ResultadoSeed:
    try:
        async with get_sessionmaker()() as session:
            return await executar_seed(
                session,
                settings,
                email=args.email,
                nome=args.nome,
                obter_senha=lambda: _obter_senha_cli(
                    settings, interativo=not args.nao_interativo and terminal_interativo()
                ),
                redefinir_senha=args.redefinir_senha,
            )
    finally:
        await get_engine().dispose()


def main(argv: list[str] | None = None) -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Seed inicial do SIGE Conselho.")
    parser.add_argument("--email", default=settings.seed_admin_email)
    parser.add_argument("--nome", default=settings.seed_admin_nome)
    parser.add_argument(
        "--redefinir-senha",
        action="store_true",
        help="Redefine a senha do administrador, se ele já existir.",
    )
    parser.add_argument(
        "--nao-interativo",
        action="store_true",
        help="Nunca pede senha no terminal (usa SEED_ADMIN_PASSWORD ou gera uma aleatória).",
    )
    args = parser.parse_args(argv)

    try:
        resultado = asyncio.run(_main_async(args, settings))
    except BancoNaoMigradoError:
        print("Banco sem tabelas. Execute antes: alembic upgrade head", file=sys.stderr)
        return 2
    except (SenhaFracaError, ValueError) as exc:
        print(f"Erro: {exc}", file=sys.stderr)
        return 2

    print(
        "Configuração institucional:", "criada" if resultado.configuracao_criada else "já existia"
    )
    if resultado.admin_criado:
        print(f"Administrador criado: {resultado.admin_email} (perfil gestao)")
    elif resultado.senha_redefinida:
        print(f"Senha redefinida para: {resultado.admin_email}")
    else:
        print(f"Administrador já existia: {resultado.admin_email} (nada alterado)")
    if resultado.senha_gerada:
        print("\nSenha temporária gerada (exibida apenas agora; troca obrigatória no 1º acesso):")
        print(f"    {resultado.senha_gerada}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
