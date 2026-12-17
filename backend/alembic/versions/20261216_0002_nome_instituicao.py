"""nome da instituição

Acrescenta `configuracao_institucional.nome_instituicao`, usado no timbre dos documentos
exportados (dossiê da turma, ficha individual e carta de convocação).

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-16 21:10:00

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # batch_alter_table: no SQLite, ALTER TABLE é recriado com segurança pelo Alembic.
    with op.batch_alter_table('configuracao_institucional') as batch:
        batch.add_column(sa.Column('nome_instituicao', sa.String(length=200), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('configuracao_institucional') as batch:
        batch.drop_column('nome_instituicao')
