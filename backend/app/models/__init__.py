"""Importa todos os modelos para registrá-los no `Base.metadata` (Alembic/testes)."""

from app.models.academic import (
    Aluno,
    Curso,
    Disciplina,
    Matricula,
    OfertaDisciplina,
    PeriodoLetivo,
    RegistroAcademico,
    Turma,
)
from app.models.audit import AuditLog
from app.models.council import ConselhoClasse, EncaminhamentoConselho
from app.models.settings import ConfiguracaoInstitucional
from app.models.sync import Snapshot, SyncJob
from app.models.user import EscopoAcesso, User

__all__ = [
    "Aluno",
    "AuditLog",
    "ConfiguracaoInstitucional",
    "ConselhoClasse",
    "Curso",
    "Disciplina",
    "EncaminhamentoConselho",
    "EscopoAcesso",
    "Matricula",
    "OfertaDisciplina",
    "PeriodoLetivo",
    "RegistroAcademico",
    "Snapshot",
    "SyncJob",
    "Turma",
    "User",
]
