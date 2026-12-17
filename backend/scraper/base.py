"""Interface comum dos coletores do SIGE."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from types import TracebackType
from typing import ClassVar, Self

from scraper.models import CredenciaisSige, PacoteTurma, PeriodoColetado, TurmaColetada

# Callback de progresso dentro de uma turma: (descrição da etapa, fração 0..1).
AoProgredir = Callable[[str, float], Awaitable[None]]


@dataclass(frozen=True)
class ConfigColetor:
    base_url: str = ""
    intervalo_requisicoes_s: float = 1.0
    max_tentativas: int = 4
    backoff_base_s: float = 2.0
    timeout_s: float = 30.0
    headless: bool = True
    numero_periodos: int = 4
    mock_seed: int = 42
    mock_intervalo_s: float = 0.1


class BaseSigeCollector(ABC):
    """Contrato de um coletor.

    Ciclo de vida:
        async with coletor:
            await coletor.autenticar(credenciais)      # descarta as credenciais
            periodos = await coletor.listar_periodos(ano)
            turmas = await coletor.listar_turmas(ano)
            for turma in turmas:
                pacote = await coletor.coletar_turma(turma, periodos, ao_progredir)
    """

    modo: ClassVar[str]

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        await self.fechar()

    @abstractmethod
    async def autenticar(self, credenciais: CredenciaisSige) -> None:
        """Autentica no SIGE e **descarta as credenciais** (sucesso ou falha)."""

    @abstractmethod
    async def listar_periodos(self, ano_letivo: int) -> list[PeriodoColetado]: ...

    @abstractmethod
    async def listar_turmas(self, ano_letivo: int) -> list[TurmaColetada]: ...

    @abstractmethod
    async def coletar_turma(
        self,
        turma: TurmaColetada,
        periodos: Sequence[PeriodoColetado],
        ao_progredir: AoProgredir,
    ) -> PacoteTurma:
        """Disciplinas, alunos, notas e faltas da turma nos períodos informados."""

    async def fechar(self) -> None:  # noqa: B027 - implementação opcional
        """Libera recursos (navegador, conexões)."""
