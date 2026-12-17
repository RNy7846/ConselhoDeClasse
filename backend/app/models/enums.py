"""Enumerações de domínio (armazenadas pelo *valor* em VARCHAR)."""

from __future__ import annotations

from enum import StrEnum


class PerfilUsuario(StrEnum):
    GESTAO = "gestao"
    COORDENACAO = "coordenacao"
    PROFESSOR = "professor"


class RegimeLetivo(StrEnum):
    BIMESTRAL = "bimestral"
    TRIMESTRAL = "trimestral"
    SEMESTRAL = "semestral"


class TipoSync(StrEnum):
    COMPLETA = "completa"
    INCREMENTAL = "incremental"


class StatusSync(StrEnum):
    NA_FILA = "na_fila"
    EXECUTANDO = "executando"
    CONCLUIDA = "concluida"
    FALHOU = "falhou"
    CANCELADA = "cancelada"

    @property
    def finalizado(self) -> bool:
        return self in {StatusSync.CONCLUIDA, StatusSync.FALHOU, StatusSync.CANCELADA}


class ModoColetor(StrEnum):
    MOCK = "mock"
    PLAYWRIGHT = "playwright"


class SituacaoMatricula(StrEnum):
    ATIVA = "ativa"
    TRANSFERIDA = "transferida"
    REMANEJADA = "remanejada"
    ABANDONO = "abandono"
    CANCELADA = "cancelada"


class StatusConselho(StrEnum):
    PLANEJADO = "planejado"
    EM_ANDAMENTO = "em_andamento"
    CONCLUIDO = "concluido"


class TipoEncaminhamento(StrEnum):
    CONVOCAR_RESPONSAVEIS = "convocar_responsaveis"
    MONITORIA = "monitoria"
    ACOMPANHAMENTO_PSICOPEDAGOGICO = "acompanhamento_psicopedagogico"
    RECUPERACAO_PARALELA = "recuperacao_paralela"
    PLANO_DE_ESTUDOS = "plano_de_estudos"
    BUSCA_ATIVA = "busca_ativa"
    REDE_DE_PROTECAO = "rede_de_protecao"
    OBSERVACAO = "observacao"
    OUTRO = "outro"


class StatusEncaminhamento(StrEnum):
    PENDENTE = "pendente"
    EM_ANDAMENTO = "em_andamento"
    CONCLUIDO = "concluido"
    CANCELADO = "cancelado"


class EficaciaEncaminhamento(StrEnum):
    """Avaliação, no conselho seguinte, de se a intervenção funcionou."""

    NAO_AVALIADO = "nao_avaliado"
    EFETIVO = "efetivo"
    PARCIALMENTE_EFETIVO = "parcialmente_efetivo"
    NAO_EFETIVO = "nao_efetivo"


class AcaoAuditoria(StrEnum):
    LOGIN_SUCESSO = "login_sucesso"
    LOGIN_FALHA = "login_falha"
    SENHA_ALTERADA = "senha_alterada"
    USUARIO_CRIADO = "usuario_criado"
    USUARIO_ATUALIZADO = "usuario_atualizado"
    USUARIO_DESATIVADO = "usuario_desativado"
    ESCOPO_ALTERADO = "escopo_alterado"
    CONFIGURACAO_ALTERADA = "configuracao_alterada"
    SYNC_DISPARADA = "sync_disparada"
    SYNC_CANCELADA = "sync_cancelada"
    SYNC_FINALIZADA = "sync_finalizada"
    EXPORTACAO = "exportacao"
    CONSULTA_NOMINAL = "consulta_nominal"
