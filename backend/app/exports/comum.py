"""Formatação pt-BR, rótulos e utilidades compartilhadas pelos geradores de documentos."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from analytics import Semaforo
from app.models.enums import (
    EficaciaEncaminhamento,
    SituacaoMatricula,
    StatusConselho,
    StatusEncaminhamento,
    TipoEncaminhamento,
)


def _fuso() -> tzinfo:
    # Windows não traz a base IANA (sem o pacote `tzdata`); o Brasil não tem horário de
    # verão desde 2019, então UTC-3 fixo dá o mesmo resultado para Brasília.
    try:
        return ZoneInfo("America/Sao_Paulo")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=-3), "BRT")


FUSO = _fuso()

AVISO_LGPD = (
    "Documento com dados pessoais de estudantes (LGPD). Uso restrito à equipe escolar e às "
    "famílias envolvidas; não compartilhe fora dessa finalidade."
)

ROTULO_SEMAFORO: dict[str, str] = {
    Semaforo.VERMELHO: "Risco alto",
    Semaforo.AMARELO: "Atenção",
    Semaforo.VERDE: "Adequado",
    Semaforo.SEM_DADOS: "Sem dados",
}
ROTULO_QUADRANTE: dict[str, str] = {
    "bom_desempenho": "Bom desempenho",
    "dificuldade_aprendizagem": "Dificuldade de aprendizagem",
    "risco_infrequencia": "Risco por infrequência",
    "atencao_frequencia": "Atenção à frequência",
}
ROTULO_SITUACAO: dict[str, str] = {
    SituacaoMatricula.ATIVA: "Ativa",
    SituacaoMatricula.TRANSFERIDA: "Transferida",
    SituacaoMatricula.REMANEJADA: "Remanejada",
    SituacaoMatricula.ABANDONO: "Abandono",
    SituacaoMatricula.CANCELADA: "Cancelada",
}
ROTULO_STATUS_CONSELHO: dict[str, str] = {
    StatusConselho.PLANEJADO: "Planejado",
    StatusConselho.EM_ANDAMENTO: "Em andamento",
    StatusConselho.CONCLUIDO: "Concluído",
}
ROTULO_TIPO_ENC: dict[str, str] = {
    TipoEncaminhamento.CONVOCAR_RESPONSAVEIS: "Convocar responsáveis",
    TipoEncaminhamento.MONITORIA: "Monitoria",
    TipoEncaminhamento.ACOMPANHAMENTO_PSICOPEDAGOGICO: "Acompanhamento psicopedagógico",
    TipoEncaminhamento.RECUPERACAO_PARALELA: "Recuperação paralela",
    TipoEncaminhamento.PLANO_DE_ESTUDOS: "Plano de estudos",
    TipoEncaminhamento.BUSCA_ATIVA: "Busca ativa",
    TipoEncaminhamento.REDE_DE_PROTECAO: "Rede de proteção",
    TipoEncaminhamento.OBSERVACAO: "Observação",
    TipoEncaminhamento.OUTRO: "Outro",
}
ROTULO_STATUS_ENC: dict[str, str] = {
    StatusEncaminhamento.PENDENTE: "Pendente",
    StatusEncaminhamento.EM_ANDAMENTO: "Em andamento",
    StatusEncaminhamento.CONCLUIDO: "Concluído",
    StatusEncaminhamento.CANCELADO: "Cancelado",
}
ROTULO_EFICACIA: dict[str, str] = {
    EficaciaEncaminhamento.NAO_AVALIADO: "Não avaliado",
    EficaciaEncaminhamento.EFETIVO: "Efetivo",
    EficaciaEncaminhamento.PARCIALMENTE_EFETIVO: "Parcialmente efetivo",
    EficaciaEncaminhamento.NAO_EFETIVO: "Não efetivo",
}
ROTULO_RECORTE = {"acumulado": "acumulado até o período", "periodo": "somente o período"}

MESES = (
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
)  # fmt: skip
DIAS_SEMANA = (
    "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
    "sexta-feira", "sábado", "domingo",
)  # fmt: skip


@dataclass(frozen=True)
class Metadados:
    """Quem gerou o documento e para qual instituição (rodapé e timbre)."""

    instituicao: str | None
    gerado_por: str
    gerado_em: datetime

    @property
    def gerado_em_texto(self) -> str:
        return data_hora(self.gerado_em)


def agora() -> datetime:
    return datetime.now(FUSO)


# ------------------------------------------------------------------ números e datas
def numero(valor: float | None, casas: int = 1) -> str:
    """6.25 -> '6,3' (vírgula decimal); None -> '—'."""
    if valor is None:
        return "—"
    return f"{valor:.{casas}f}".replace(".", ",")


def nota(valor: float | None) -> str:
    return numero(valor, 1)


def pct(valor: float | None, casas: int = 1) -> str:
    return "—" if valor is None else f"{numero(valor, casas)}%"


def variacao(valor: float | None, sufixo: str = "") -> str:
    if valor is None:
        return "—"
    sinal = "+" if valor > 0.05 else "-" if valor < -0.05 else "±"
    return f"{sinal}{numero(abs(valor))}{sufixo}"


def data_local(valor: datetime) -> date:
    """Dia no fuso da escola: 17/12 01:30 UTC ainda é 16/12 em Brasília."""
    return (valor.astimezone(FUSO) if valor.tzinfo else valor).date()


def data_curta(valor: date | datetime | str | None) -> str:
    if valor is None or valor == "":
        return "—"
    if isinstance(valor, str):
        valor = date.fromisoformat(valor[:10])
    if isinstance(valor, datetime):
        valor = valor.astimezone(FUSO) if valor.tzinfo else valor
    return valor.strftime("%d/%m/%Y")


def data_hora(valor: datetime) -> str:
    local = valor.astimezone(FUSO) if valor.tzinfo else valor
    return local.strftime("%d/%m/%Y, %H:%M")


def data_extenso(valor: date) -> str:
    """date(2026, 12, 16) -> '16 de dezembro de 2026'."""
    return f"{valor.day} de {MESES[valor.month - 1]} de {valor.year}"


def dia_semana(valor: date) -> str:
    return DIAS_SEMANA[valor.weekday()]


# ------------------------------------------------------------------ texto
# As fontes padrão do PDF (Helvetica, codificação WinAnsi/cp1252) não têm estes símbolos,
# usados nas descrições geradas pelo motor analítico.
_SUBSTITUTOS_PDF = {
    "→": " para ",
    "⇒": " => ",
    "≥": ">=",
    "≤": "<=",
    "−": "-",
    "⌊": "",
    "⌋": "",
    " ": " ",
}


def texto_pdf(texto: str | None) -> str:
    """Troca símbolos sem glifo nas fontes padrão e descarta o que ainda não couber em cp1252."""
    if not texto:
        return ""
    for de, para in _SUBSTITUTOS_PDF.items():
        texto = texto.replace(de, para)
    texto = re.sub(r" {2,}", " ", texto)
    return texto.encode("cp1252", errors="replace").decode("cp1252")


_INICIO_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def celula_segura(valor: object) -> object:
    """Neutraliza injeção de fórmulas (CSV/Excel): texto que começa com =, +, -, @ ganha um
    apóstrofo na frente e é exibido literalmente. Números e datas passam intactos."""
    if isinstance(valor, str) and valor.startswith(_INICIO_FORMULA):
        return "'" + valor
    return valor


def slug(texto: str, limite: int = 60) -> str:
    """'2º Ano B — Química' -> '2o-ano-b-quimica' (nome de arquivo seguro)."""
    texto = texto.replace("º", "o").replace("ª", "a")
    ascii_ = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    ascii_ = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_).strip("-").lower()
    return ascii_[:limite].strip("-") or "documento"


def nome_arquivo(*partes: str, extensao: str, quando: datetime | None = None) -> str:
    momento = (quando or agora()).strftime("%Y-%m-%d")
    return "_".join([*(slug(p) for p in partes if p), momento]) + f".{extensao}"
