"""Contratos de dados do coletor, independentes do banco e da API."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any, NoReturn

from scraper.errors import CredenciaisDescartadasError


class CredenciaisSige:
    """Credenciais do SIGE mantidas **apenas em memória**.

    Python não oferece como apagar uma string da memória com garantia; o que fazemos é
    manter uma única referência, nunca serializá-la (repr/str/pickle mascarados) e
    descartá-la logo após o login, tornando o objeto inutilizável.
    """

    __slots__ = ("_senha", "_usuario")

    def __init__(self, usuario: str, senha: str) -> None:
        self._usuario: str | None = usuario
        self._senha: str | None = senha

    @property
    def usuario(self) -> str:
        if self._usuario is None:
            raise CredenciaisDescartadasError
        return self._usuario

    @property
    def senha(self) -> str:
        if self._senha is None:
            raise CredenciaisDescartadasError
        return self._senha

    @property
    def descartadas(self) -> bool:
        return self._senha is None

    def descartar(self) -> None:
        self._usuario = None
        self._senha = None

    def __repr__(self) -> str:
        return "CredenciaisSige(usuario='***', senha='***')"

    __str__ = __repr__

    def __reduce__(self) -> NoReturn:
        raise TypeError("Credenciais do SIGE não podem ser serializadas.")


@dataclass(frozen=True)
class FiltroColeta:
    ano_letivo: int
    periodos: tuple[int, ...] | None = None  # ordens (1 = 1º bimestre...)
    turmas: tuple[str, ...] | None = None  # códigos das turmas no SIGE

    @property
    def incremental(self) -> bool:
        return bool(self.periodos or self.turmas)

    def como_dict(self) -> dict[str, Any]:
        return {
            "ano_letivo": self.ano_letivo,
            "periodos": list(self.periodos) if self.periodos else None,
            "turmas": list(self.turmas) if self.turmas else None,
        }


@dataclass(frozen=True)
class PeriodoColetado:
    codigo_sige: str
    ordem: int
    nome: str
    ano_letivo: int
    data_inicio: date | None = None
    data_fim: date | None = None
    encerrado: bool = False


@dataclass(frozen=True)
class CursoColetado:
    codigo_sige: str | None
    nome: str


@dataclass(frozen=True)
class TurmaColetada:
    codigo_sige: str
    nome: str
    ano_letivo: int
    serie: str | None = None
    turno: str | None = None
    curso: CursoColetado | None = None


@dataclass(frozen=True)
class DisciplinaColetada:
    codigo_sige: str
    nome: str
    area_conhecimento: str | None = None
    professor_nome: str | None = None
    carga_horaria_anual: int | None = None


@dataclass(frozen=True)
class AlunoColetado:
    matricula_sige: str
    nome: str
    nome_social: str | None = None
    responsavel_nome: str | None = None
    situacao: str = "ativa"  # vocabulário de app.models.enums.SituacaoMatricula
    numero_chamada: int | None = None


@dataclass(frozen=True)
class RegistroColetado:
    matricula_sige: str
    disciplina_codigo: str
    periodo_ordem: int
    nota: float | None
    nota_recuperacao: float | None
    faltas: int
    aulas_dadas: int | None
    aulas_previstas: int | None
    situacao_sige: str | None = None


@dataclass
class PacoteTurma:
    """Tudo o que foi coletado de uma turma nos períodos solicitados."""

    turma: TurmaColetada
    disciplinas: list[DisciplinaColetada]
    alunos: list[AlunoColetado]
    registros: list[RegistroColetado]
    avisos: list[str] = field(default_factory=list)
