"""Planilhas Excel (openpyxl) e CSV (padrão brasileiro: `;`, vírgula decimal, UTF-8 com BOM).

Todo texto passa por `celula_segura`: nomes e descrições digitados pela equipe nunca viram
fórmula ao abrir o arquivo (injeção de fórmulas em CSV/Excel).
"""

from __future__ import annotations

import csv
import io
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

from app.exports.comum import (
    AVISO_LGPD,
    ROTULO_EFICACIA,
    ROTULO_QUADRANTE,
    ROTULO_RECORTE,
    ROTULO_SEMAFORO,
    ROTULO_STATUS_CONSELHO,
    ROTULO_STATUS_ENC,
    ROTULO_TIPO_ENC,
    Metadados,
    celula_segura,
    data_curta,
    data_local,
    numero,
)
from app.schemas.conselhos import EncaminhamentoListaOut
from app.schemas.painel import PainelTurmaOut

Valor = str | int | float | date | datetime | None


@dataclass(frozen=True)
class Coluna:
    titulo: str
    largura: float = 12
    formato: str | None = None  # number_format do Excel
    semaforo: bool = False  # pinta a célula pelo rótulo de situação


@dataclass(frozen=True)
class Tabela:
    nome: str
    colunas: Sequence[Coluna]
    linhas: Sequence[Sequence[Valor]]


NOTA = "0.0"
PERCENTUAL = '0.0"%"'
INTEIRO = "0"
DATA = "DD/MM/YYYY"

_CABECALHO = PatternFill("solid", fgColor="1B64BE")
_FUNDO_SITUACAO = {
    ROTULO_SEMAFORO["vermelho"]: ("FDEAEA", "A8201F"),
    ROTULO_SEMAFORO["amarelo"]: ("FFF5DC", "7A5200"),
    ROTULO_SEMAFORO["verde"]: ("E6F6E9", "006C10"),
    ROTULO_SEMAFORO["sem_dados"]: ("F0F0F0", "5C5C5C"),
}


def _arredondar(valor: float | None) -> float | None:
    return None if valor is None else round(valor, 2)


# ------------------------------------------------------------------ dados da turma
def tabela_alunos(p: PainelTurmaOut) -> Tabela:
    colunas = [
        Coluna("Nº", 6, INTEIRO),
        Coluna("Aluno", 34),
        Coluna("Matrícula", 14),
        Coluna("Situação", 13, semaforo=True),
        Coluna("Média geral", 11, NOTA),
        Coluna("Frequência (%)", 13, PERCENTUAL),
        Coluna("Disciplinas em risco", 12, INTEIRO),
        Coluna("Disciplinas em atenção", 12, INTEIRO),
        Coluna("Risco por faltas", 11, INTEIRO),
        Coluna("Quedas bruscas", 10, INTEIRO),
        Coluna("Quadrante", 26),
    ]
    for d in p.disciplinas:
        colunas += [
            Coluna(f"{d.nome} - média", 12, NOTA),
            Coluna(f"{d.nome} - freq. (%)", 12, PERCENTUAL),
            Coluna(f"{d.nome} - situação", 13, semaforo=True),
        ]
    colunas.append(Coluna("Motivos", 70))

    linhas: list[list[Valor]] = []
    for a in p.alunos:
        r = a.resumo
        linha: list[Valor] = [
            a.numero_chamada,
            a.nome,
            a.matricula_sige,
            ROTULO_SEMAFORO[r.semaforo],
            _arredondar(r.media_geral),
            _arredondar(r.frequencia_geral),
            r.disciplinas_vermelho,
            r.disciplinas_amarelo,
            r.disciplinas_risco_falta,
            a.quedas,
            ROTULO_QUADRANTE.get(r.quadrante or "", ""),
        ]
        por_disc = {d.disciplina_id: d for d in a.disciplinas}
        for d in p.disciplinas:
            c = por_disc.get(d.id)
            linha += (
                [_arredondar(c.media), _arredondar(c.frequencia), ROTULO_SEMAFORO[c.semaforo]]
                if c
                else [None, None, None]
            )
        linha.append("; ".join(r.motivos))
        linhas.append(linha)
    return Tabela("Alunos", colunas, linhas)


def tabela_disciplinas(p: PainelTurmaOut) -> Tabela:
    colunas = [
        Coluna("Disciplina", 26),
        Coluna("Professor(a)", 26),
        Coluna("Média da turma", 12, NOTA),
        Coluna("% abaixo da média", 12, PERCENTUAL),
        Coluna("Abaixo da média", 10, INTEIRO),
        Coluna("Alunos avaliados", 10, INTEIRO),
        Coluna("Frequência média (%)", 13, PERCENTUAL),
        Coluna("Alunos em risco alto", 12, INTEIRO),
    ]
    linhas: list[list[Valor]] = [
        [
            d.nome,
            d.professor_nome,
            _arredondar(d.media),
            _arredondar(d.percentual_abaixo),
            d.abaixo_media,
            d.alunos_avaliados,
            _arredondar(d.frequencia_media),
            d.alunos_vermelho,
        ]
        for d in p.disciplinas_criticas
    ]
    return Tabela("Disciplinas", colunas, linhas)


def tabela_quedas(p: PainelTurmaOut) -> Tabela:
    colunas = [
        Coluna("Aluno", 34),
        Coluna("Disciplina", 22),
        Coluna("Tipo", 10),
        Coluna("Período", 9, INTEIRO),
        Coluna("Descrição", 70),
    ]
    linhas: list[list[Valor]] = [
        [
            q.aluno_nome,
            q.disciplina_nome,
            "Nota" if q.tipo == "nota" else "Faltas",
            q.periodo,
            q.descricao,
        ]
        for q in p.quedas
    ]
    return Tabela("Quedas bruscas", colunas, linhas)


def _sobre_turma(p: PainelTurmaOut, meta: Metadados) -> list[tuple[str, Valor]]:
    periodo = next((x.nome for x in p.periodos if x.ordem == p.periodo_referencia), None)
    pr = p.parametros
    return [
        ("Instituição", meta.instituicao or "—"),
        ("Turma", p.turma.nome),
        ("Curso / turno", " · ".join(x for x in (p.turma.curso_nome, p.turma.turno) if x)),
        ("Ano letivo", p.turma.ano_letivo),
        ("Período de referência", periodo or "—"),
        ("Recorte", ROTULO_RECORTE[p.recorte]),
        ("Média mínima", pr.media_minima),
        ("Frequência mínima (%)", pr.frequencia_minima),
        ("Alerta de frequência (%)", pr.frequencia_alerta),
        ("Alunos ativos", p.kpis.alunos),
        ("Gerado por", meta.gerado_por),
        ("Gerado em", meta.gerado_em_texto),
        ("Aviso", AVISO_LGPD),
    ]


# ------------------------------------------------------------------ encaminhamentos
def tabela_encaminhamentos(itens: Sequence[EncaminhamentoListaOut]) -> Tabela:
    colunas = [
        Coluna("Turma", 12),
        Coluna("Período", 13),
        Coluna("Ano letivo", 9, INTEIRO),
        Coluna("Aluno", 32),
        Coluna("Tipo", 24),
        Coluna("Descrição", 60),
        Coluna("Responsável", 24),
        Coluna("Prazo", 11, DATA),
        Coluna("Prazo vencido", 9),
        Coluna("Status", 13),
        Coluna("Eficácia", 18),
        Coluna("Conselho", 13),
        Coluna("Registrado por", 22),
        Coluna("Registrado em", 11, DATA),
    ]
    linhas: list[list[Valor]] = [
        [
            e.turma_nome,
            e.periodo_nome,
            e.ano_letivo,
            e.aluno_nome,
            ROTULO_TIPO_ENC[e.tipo],
            e.descricao,
            e.responsavel_nome,
            e.prazo,
            "Sim" if e.vencido else "Não",
            ROTULO_STATUS_ENC[e.status],
            ROTULO_EFICACIA[e.eficacia],
            ROTULO_STATUS_CONSELHO[e.conselho_status],
            e.criado_por_nome,
            data_local(e.created_at),
        ]
        for e in itens
    ]
    return Tabela("Encaminhamentos", colunas, linhas)


# ------------------------------------------------------------------ escrita
def _escrever_tabela(ws: Worksheet, tabela: Tabela) -> None:
    ws.append([c.titulo for c in tabela.colunas])
    for linha in tabela.linhas:
        ws.append([celula_segura(v) for v in linha])
    for i, col in enumerate(tabela.colunas, start=1):
        letra = get_column_letter(i)
        ws.column_dimensions[letra].width = col.largura
        cab = ws.cell(row=1, column=i)
        cab.font = Font(bold=True, color="FFFFFF")
        cab.fill = _CABECALHO
        cab.alignment = Alignment(vertical="center", wrap_text=True)
        for linha_ws in range(2, len(tabela.linhas) + 2):
            celula = ws.cell(row=linha_ws, column=i)
            if col.formato:
                celula.number_format = col.formato
            if col.semaforo and celula.value in _FUNDO_SITUACAO:
                fundo, tinta = _FUNDO_SITUACAO[str(celula.value)]
                celula.fill = PatternFill("solid", fgColor=fundo)
                celula.font = Font(color=tinta)
    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "C2" if len(tabela.colunas) > 6 else "A2"
    if tabela.linhas:
        ws.auto_filter.ref = ws.dimensions


def _escrever_sobre(ws: Worksheet, pares: Sequence[tuple[str, Valor]]) -> None:
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 90
    for rotulo, valor in pares:
        ws.append([rotulo, celula_segura(valor)])
        ws.cell(row=ws.max_row, column=1).font = Font(bold=True)
        ws.cell(row=ws.max_row, column=2).alignment = Alignment(wrap_text=True)


def _livro(tabelas: Sequence[Tabela], sobre: Sequence[tuple[str, Valor]], titulo: str) -> bytes:
    wb = Workbook()
    primeira = True
    for tabela in tabelas:
        ws = wb.active if primeira else wb.create_sheet()
        ws.title = tabela.nome
        _escrever_tabela(ws, tabela)
        primeira = False
    _escrever_sobre(wb.create_sheet("Sobre"), sobre)
    wb.properties.creator = "SIGE Conselho"
    wb.properties.title = titulo
    saida = io.BytesIO()
    wb.save(saida)
    return saida.getvalue()


def _csv(tabela: Tabela) -> bytes:
    def texto(valor: Valor) -> str:
        if valor is None:
            return ""
        if isinstance(valor, bool):
            return "Sim" if valor else "Não"
        if isinstance(valor, float):
            return numero(valor, 2).rstrip("0").rstrip(",") if valor % 1 else numero(valor, 0)
        if isinstance(valor, datetime | date):
            return data_curta(valor)
        return str(celula_segura(valor))

    saida = io.StringIO()
    escritor = csv.writer(saida, delimiter=";", lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    escritor.writerow([c.titulo for c in tabela.colunas])
    escritor.writerows([[texto(v) for v in linha] for linha in tabela.linhas])
    # BOM: o Excel em português só reconhece UTF-8 (acentos) com ele.
    return saida.getvalue().encode("utf-8-sig")


# ------------------------------------------------------------------ API pública
def planilha_turma_xlsx(p: PainelTurmaOut, meta: Metadados) -> bytes:
    return _livro(
        [tabela_alunos(p), tabela_disciplinas(p), tabela_quedas(p)],
        _sobre_turma(p, meta),
        f"Turma {p.turma.nome} - {p.turma.ano_letivo}",
    )


def planilha_turma_csv(p: PainelTurmaOut) -> bytes:
    return _csv(tabela_alunos(p))


def planilha_encaminhamentos_xlsx(
    itens: Sequence[EncaminhamentoListaOut], meta: Metadados, filtros: str
) -> bytes:
    sobre: list[tuple[str, Valor]] = [
        ("Instituição", meta.instituicao or "—"),
        ("Filtros", filtros),
        ("Registros", len(itens)),
        ("Gerado por", meta.gerado_por),
        ("Gerado em", meta.gerado_em_texto),
        ("Aviso", AVISO_LGPD),
    ]
    return _livro([tabela_encaminhamentos(itens)], sobre, "Encaminhamentos dos conselhos")


def planilha_encaminhamentos_csv(itens: Sequence[EncaminhamentoListaOut]) -> bytes:
    return _csv(tabela_encaminhamentos(itens))
