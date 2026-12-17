"""Documentos em PDF (ReportLab): dossiê da turma (com ata do conselho), ficha individual e
carta de convocação dos responsáveis.

Regras de apresentação, as mesmas das telas:
- situação sempre com rótulo em texto; nas notas por disciplina, um marcador impresso
  ("!" risco alto, "*" atenção) repete o que o fundo colorido mostra, legível em preto e branco;
- gráficos com uma única cor de série, textos nas tintas do texto e linha de referência
  na média mínima; séries distintas também pelo traço (contínuo × tracejado);
- rodapé com o aviso LGPD, quem gerou, quando e "Página X de Y".
"""

from __future__ import annotations

import io
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import (
    BaseDocTemplate,
    CondPageBreak,
    Flowable,
    Frame,
    KeepTogether,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

from app.exports.comum import (
    AVISO_LGPD,
    ROTULO_EFICACIA,
    ROTULO_QUADRANTE,
    ROTULO_RECORTE,
    ROTULO_SEMAFORO,
    ROTULO_SITUACAO,
    ROTULO_STATUS_CONSELHO,
    ROTULO_STATUS_ENC,
    ROTULO_TIPO_ENC,
    Metadados,
    data_curta,
    data_extenso,
    dia_semana,
    nota,
    pct,
    texto_pdf,
)
from app.schemas.conselhos import ConselhoDetalheOut
from app.schemas.painel import FichaAlunoOut, PainelTurmaOut

# ------------------------------------------------------------------ paleta (tokens do app)
TINTA = colors.HexColor("#191919")
TINTA_2 = colors.HexColor("#5c5c5c")
GRADE = colors.HexColor("#e7e7e7")
BORDA = colors.HexColor("#dcdcdc")
MARCA = colors.HexColor("#1b64be")
SERIE = colors.HexColor("#257de0")
REFERENCIA_TURMA = colors.HexColor("#8a8a8a")
CRITICO = colors.HexColor("#dc3c3d")
PLANO = colors.HexColor("#f6f7f9")

STATUS_COR: dict[str, tuple[Any, Any]] = {  # semáforo -> (fundo, texto)
    "vermelho": (colors.HexColor("#fdeaea"), colors.HexColor("#a8201f")),
    "amarelo": (colors.HexColor("#fff5dc"), colors.HexColor("#7a5200")),
    "verde": (colors.HexColor("#e6f6e9"), colors.HexColor("#006c10")),
    "sem_dados": (colors.HexColor("#f0f0f0"), TINTA_2),
}
MARCADOR = {"vermelho": " !", "amarelo": " *", "verde": "", "sem_dados": ""}
ABERTOS = ("pendente", "em_andamento")


# ------------------------------------------------------------------ estilos
def _estilo(nome: str, **kw: Any) -> ParagraphStyle:
    base: dict[str, Any] = {"fontName": "Helvetica", "fontSize": 9, "leading": 12}
    base["textColor"] = TINTA
    base.update(kw)
    return ParagraphStyle(nome, **base)


EST: dict[str, ParagraphStyle] = {
    "corpo": _estilo("corpo"),
    "pequeno": _estilo("pequeno", fontSize=7.5, leading=9.5, textColor=TINTA_2),
    "titulo": _estilo("titulo", fontName="Helvetica-Bold", fontSize=16, leading=20),
    "nome": _estilo("nome", fontName="Helvetica-Bold", fontSize=18, leading=22),
    "subtitulo": _estilo("subtitulo", fontSize=9.5, leading=13, textColor=TINTA_2),
    "secao": _estilo(
        "secao", fontName="Helvetica-Bold", fontSize=11, leading=14, spaceBefore=10, spaceAfter=5
    ),
    "celula": _estilo("celula", fontSize=8, leading=10),
    "cabecalho": _estilo(
        "cabecalho", fontName="Helvetica-Bold", fontSize=7.5, leading=9, textColor=colors.white
    ),
    "kpi_rotulo": _estilo("kpi_rotulo", fontSize=7.5, leading=9, textColor=TINTA_2),
    "kpi_valor": _estilo("kpi_valor", fontName="Helvetica-Bold", fontSize=14, leading=17),
    "carta": _estilo("carta", fontSize=10.5, leading=15.5, alignment=TA_JUSTIFY, spaceAfter=8),
    "carta_direita": _estilo("carta_direita", fontSize=10.5, alignment=TA_RIGHT),
    "carta_centro": _estilo(
        "carta_centro",
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=17,
        alignment=TA_CENTER,
        spaceAfter=4,
    ),
}


def t(texto: str | None) -> str:
    """Texto dinâmico pronto para a marcação do Paragraph (escapado e em cp1252)."""
    return escape(texto_pdf(texto))


def par(texto: str | None, estilo: str = "corpo") -> Paragraph:
    """Parágrafo com texto escapado: nada digitado pelo usuário vira marcação."""
    return Paragraph(t(texto), EST[estilo])


def par_html(marcacao: str, estilo: str = "corpo") -> Paragraph:
    """Parágrafo com marcação montada aqui; as partes dinâmicas devem passar por `t()`."""
    return Paragraph(marcacao, EST[estilo])


def cabecalhos(*titulos: str) -> list[Paragraph]:
    return [par(x, "cabecalho") for x in titulos]


# ------------------------------------------------------------------ página
class _CanvasNumerado(Canvas):  # type: ignore[misc]
    """Desenha cabeçalho/rodapé depois de conhecer o total de páginas ("Página X de Y")."""

    def __init__(self, *args: Any, desenhar: Callable[[Canvas, int, int], None], **kw: Any) -> None:
        super().__init__(*args, **kw)
        self._desenhar = desenhar
        self._estados: list[dict[str, Any]] = []

    def showPage(self) -> None:  # nome definido pela API do ReportLab
        self._estados.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total = len(self._estados)
        for numero, estado in enumerate(self._estados, start=1):
            self.__dict__.update(estado)
            self._desenhar(self, numero, total)
            super().showPage()
        super().save()


@dataclass
class _Pagina:
    titulo: str
    meta: Metadados
    tamanho: tuple[float, float]
    # Documento interno: cabeçalho, aviso LGPD e autoria. A carta às famílias não os leva
    # (quem a gerou fica na auditoria).
    interno: bool = True
    margem: float = 14 * mm

    def desenhar(self, c: Canvas, numero: int, total: int) -> None:
        largura, altura = self.tamanho
        m = self.margem
        c.saveState()
        c.setStrokeColor(BORDA)
        c.setLineWidth(0.5)
        c.setFillColor(TINTA_2)
        if self.interno:
            c.setFont("Helvetica", 7.5)
            esquerda = "SIGE Conselho"
            if self.meta.instituicao:
                esquerda += f" · {self.meta.instituicao}"
            c.drawString(m, altura - 9 * mm, texto_pdf(esquerda))
            c.drawRightString(largura - m, altura - 9 * mm, texto_pdf(self.titulo))
            c.line(m, altura - 10.5 * mm, largura - m, altura - 10.5 * mm)
        c.line(m, 13 * mm, largura - m, 13 * mm)
        c.setFont("Helvetica", 6.5)
        if self.interno:
            c.drawString(m, 9.5 * mm, texto_pdf(AVISO_LGPD))
            autoria = f"Gerado por {self.meta.gerado_por} em {self.meta.gerado_em_texto}."
            c.drawString(m, 6.5 * mm, texto_pdf(autoria))
        c.drawRightString(largura - m, 6.5 * mm, f"Página {numero} de {total}")
        c.restoreState()


def _renderizar(pagina: _Pagina, historia: Sequence[Flowable]) -> bytes:
    saida = io.BytesIO()
    largura, altura = pagina.tamanho
    m = pagina.margem
    topo = 15 * mm if pagina.interno else 12 * mm
    doc = BaseDocTemplate(
        saida,
        pagesize=pagina.tamanho,
        leftMargin=m,
        rightMargin=m,
        topMargin=topo,
        bottomMargin=17 * mm,
        title=texto_pdf(pagina.titulo),
        author=texto_pdf(pagina.meta.gerado_por),
        creator="SIGE Conselho",
    )
    frame = Frame(m, 17 * mm, largura - 2 * m, altura - topo - 17 * mm, id="conteudo")
    doc.addPageTemplates([PageTemplate(id="padrao", frames=[frame])])

    def fabrica(*args: Any, **kw: Any) -> _CanvasNumerado:
        return _CanvasNumerado(*args, desenhar=pagina.desenhar, **kw)

    doc.build(list(historia), canvasmaker=fabrica)
    return saida.getvalue()


# ------------------------------------------------------------------ blocos reutilizáveis
def _estilo_tabela(com_cabecalho: bool = True) -> list[tuple[Any, ...]]:
    estilo: list[tuple[Any, ...]] = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TEXTCOLOR", (0, 0), (-1, -1), TINTA),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, GRADE),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]
    if com_cabecalho:
        estilo += [
            ("BACKGROUND", (0, 0), (-1, 0), MARCA),
            ("VALIGN", (0, 0), (-1, 0), "BOTTOM"),
        ]
    return estilo


def _tabela(
    linhas: list[list[Any]], larguras: Sequence[float], extra: Sequence[tuple[Any, ...]] = ()
) -> Table:
    tabela = Table(linhas, colWidths=list(larguras), repeatRows=1, hAlign="LEFT")
    tabela.setStyle(TableStyle([*_estilo_tabela(), *extra]))
    return tabela


def _situacao(semaforo: str) -> Paragraph:
    estilo = _estilo(
        f"situacao_{semaforo}",
        fontSize=8,
        leading=10,
        fontName="Helvetica-Bold",
        textColor=STATUS_COR[semaforo][1],
    )
    return Paragraph(escape(ROTULO_SEMAFORO[semaforo]), estilo)


def _fundo(semaforo: str, coluna: int, linha: int) -> tuple[Any, ...]:
    return ("BACKGROUND", (coluna, linha), (coluna, linha), STATUS_COR[semaforo][0])


def _kpis(itens: Sequence[tuple[str, str, str]], largura: float) -> Table:
    """Linha de indicadores: (rótulo, valor, detalhe)."""
    celulas = [
        [par(rotulo, "kpi_rotulo"), par(valor, "kpi_valor"), par(detalhe, "kpi_rotulo")]
        for rotulo, valor, detalhe in itens
    ]
    tabela = Table([celulas], colWidths=[largura / len(itens)] * len(itens))
    tabela.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, -1), PLANO),
                ("LINEAFTER", (0, 0), (-2, -1), 3, colors.white),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return tabela


def _rotulo(
    x: float,
    y: float,
    texto: str,
    tamanho: float = 7.5,
    cor: Any = TINTA,
    ancora: str = "start",
    negrito: bool = False,
) -> String:
    return String(
        x,
        y,
        texto_pdf(texto),
        fontName="Helvetica-Bold" if negrito else "Helvetica",
        fontSize=tamanho,
        fillColor=cor,
        textAnchor=ancora,
    )


def _grafico_barras(itens: Sequence[tuple[str, float]], largura: float) -> Drawing:
    """Barras horizontais de % (0–100), uma cor, valor rotulado na ponta de cada barra."""
    rotulo_w, espessura, passo = 120.0, 11.0, 17.0
    area = largura - rotulo_w - 40
    altura = passo * len(itens) + 22
    d = Drawing(largura, altura)
    for marca in (0, 25, 50, 75, 100):
        xm = rotulo_w + area * marca / 100
        d.add(Line(xm, 14, xm, altura - 2, strokeColor=GRADE, strokeWidth=0.5))
        d.add(_rotulo(xm, 4, f"{marca}%", 6.5, TINTA_2, "middle"))
    for i, (nome, valor) in enumerate(itens):
        y = altura - (i + 1) * passo
        d.add(_rotulo(rotulo_w - 5, y + 2.5, nome[:28], ancora="end"))
        comprimento = max(area * min(valor, 100) / 100, 0.8)
        d.add(Rect(rotulo_w, y, comprimento, espessura, fillColor=SERIE, strokeColor=None))
        d.add(_rotulo(rotulo_w + comprimento + 4, y + 2.5, pct(valor, 0)))
    d.add(Line(rotulo_w, 14, rotulo_w, altura - 2, strokeColor=BORDA, strokeWidth=0.8))
    return d


def _grafico_linhas(
    rotulos: Sequence[str],
    aluno: Sequence[float | None],
    turma: Sequence[float | None],
    referencia: float,
    largura: float,
) -> Drawing:
    """Média do estudante (azul, contínua) × média da turma (cinza, tracejada), escala 0–10."""
    altura = 165.0
    x0, y0, w, h = 26.0, 22.0, largura - 40, altura - 48
    d = Drawing(largura, altura)

    def ya(valor: float) -> float:
        return y0 + h * valor / 10

    for v in (0, 2, 4, 6, 8, 10):
        d.add(Line(x0, ya(v), x0 + w, ya(v), strokeColor=GRADE, strokeWidth=0.5))
        d.add(_rotulo(x0 - 5, ya(v) - 2.5, str(v), 7, TINTA_2, "end"))
    n = max(len(rotulos), 1)
    xs = [x0 + w * (i + 0.5) / n for i in range(n)]
    for xp, nome in zip(xs, rotulos, strict=False):
        d.add(_rotulo(xp, y0 - 12, nome, 7, TINTA_2, "middle"))
    tracejado_ref = [1.5, 2]
    d.add(
        Line(
            x0,
            ya(referencia),
            x0 + w,
            ya(referencia),
            strokeColor=CRITICO,
            strokeWidth=0.8,
            strokeDashArray=tracejado_ref,
        )
    )

    def serie(valores: Sequence[float | None], cor: Any, tracejada: bool) -> None:
        pontos = [(xp, ya(vp)) for xp, vp in zip(xs, valores, strict=False) if vp is not None]
        if len(pontos) > 1:
            d.add(
                PolyLine(
                    [coord for ponto in pontos for coord in ponto],
                    strokeColor=cor,
                    strokeWidth=1.5 if tracejada else 2,
                    strokeDashArray=[3, 2] if tracejada else None,
                )
            )
        raio = 1.8 if tracejada else 2.6
        for xp, yp in pontos:
            d.add(Circle(xp, yp, raio, fillColor=cor, strokeColor=colors.white, strokeWidth=1))

    serie(turma, REFERENCIA_TURMA, tracejada=True)
    serie(aluno, SERIE, tracejada=False)
    for xp, va, vt in zip(xs, aluno, turma, strict=False):
        if va is None:
            continue
        # Abaixo da turma ou da média mínima, o rótulo vai sob o ponto, longe das linhas.
        abaixo = va < referencia + 0.6 or (vt is not None and vt > va)
        yr = ya(va) - 11 if abaixo and va >= 1 else ya(va) + 6
        d.add(_rotulo(xp, yr, nota(va), ancora="middle", negrito=True))

    # Legenda: a identidade da série não depende só da cor (contínua × tracejada).
    ly = altura - 9
    legenda: list[tuple[str, Any, float, list[float] | None]] = [
        ("Estudante", SERIE, 2, None),
        ("Média da turma", REFERENCIA_TURMA, 1.5, [3, 2]),
        (f"Média mínima ({nota(referencia)})", CRITICO, 0.8, tracejado_ref),
    ]
    xl = x0
    for texto, cor, espessura, traco in legenda:
        d.add(
            Line(
                xl,
                ly + 2.5,
                xl + 16,
                ly + 2.5,
                strokeColor=cor,
                strokeWidth=espessura,
                strokeDashArray=traco,
            )
        )
        d.add(_rotulo(xl + 20, ly, texto))
        xl += 30 + 4.2 * len(texto)
    return d


# ------------------------------------------------------------------ dossiê da turma
@dataclass(frozen=True)
class AtaConselho:
    conselho: ConselhoDetalheOut
    congelada: bool


def _percentual_de(parte: int, total: int) -> str:
    return pct(100 * parte / total, 0) + " dos alunos" if total else "—"


def dossie_turma_pdf(p: PainelTurmaOut, meta: Metadados, ata: AtaConselho | None = None) -> bytes:
    tamanho = landscape(A4)
    largura = tamanho[0] - 28 * mm
    periodo = next((x.nome for x in p.periodos if x.ordem == p.periodo_referencia), None)
    rotulo_doc = "Conselho de Classe" if ata else "Dossiê da turma"
    h: list[Flowable] = []

    if meta.instituicao:
        h.append(par(meta.instituicao, "subtitulo"))
    h.append(par(f"{rotulo_doc} — {p.turma.nome}", "titulo"))
    partes = [p.turma.curso_nome, p.turma.turno, f"Ano letivo {p.turma.ano_letivo}"]
    if periodo:
        partes.append(f"Referência: {periodo} ({ROTULO_RECORTE[p.recorte]})")
    h.append(par(" · ".join(x for x in partes if x), "subtitulo"))
    if ata:
        c = ata.conselho
        situacao = [
            f"Status: {ROTULO_STATUS_CONSELHO[c.status]}",
            f"Reunião: {data_curta(c.data_reuniao)}",
            "Dados congelados na conclusão do conselho" if ata.congelada else "Dados atuais",
        ]
        h.append(par(" · ".join(situacao), "subtitulo"))
    h.append(Spacer(1, 6))

    k = p.kpis
    pr = p.parametros
    h.append(
        _kpis(
            [
                ("Alunos ativos", str(k.alunos), f"{len(p.alunos_inativos)} inativo(s)"),
                ("Risco alto", str(k.vermelho), _percentual_de(k.vermelho, k.alunos)),
                ("Atenção", str(k.amarelo), _percentual_de(k.amarelo, k.alunos)),
                ("Adequados", str(k.verde), _percentual_de(k.verde, k.alunos)),
                ("Média da turma", nota(k.media_geral), f"mínima {nota(pr.media_minima)}"),
                (
                    "Frequência",
                    pct(k.frequencia_geral),
                    f"mínima {pct(pr.frequencia_minima, 0)}",
                ),
            ],
            largura,
        )
    )

    h.extend(_secao_alunos(p, largura))
    h.extend(_secao_disciplinas(p, largura))
    h.extend(_secao_quedas(p, largura))
    if ata:
        h.extend(_secao_ata(ata.conselho, largura))

    titulo = f"{'Ata do conselho' if ata else 'Dossiê da turma'} - {p.turma.nome}"
    return _renderizar(_Pagina(titulo, meta, tamanho), h)


def _secao_alunos(p: PainelTurmaOut, largura: float) -> list[Flowable]:
    disciplinas = p.disciplinas
    fixas = [20.0, 150.0, 58.0, 34.0, 40.0, 34.0]
    largura_disc = max((largura - sum(fixas)) / max(len(disciplinas), 1), 30.0)
    titulos = ["Nº", "Aluno", "Situação", "Média", "Freq.", "Disc. risco"]
    linhas: list[list[Any]] = [cabecalhos(*titulos, *(x.nome for x in disciplinas))]
    extra: list[tuple[Any, ...]] = [
        ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
        ("ALIGN", (0, 1), (0, -1), "RIGHT"),
    ]
    for i, aluno in enumerate(p.alunos, start=1):
        r = aluno.resumo
        linha: list[Any] = [
            str(aluno.numero_chamada or ""),
            par(aluno.nome, "celula"),
            _situacao(r.semaforo),
            nota(r.media_geral),
            pct(r.frequencia_geral),
            str(r.disciplinas_vermelho),
        ]
        extra.append(_fundo(r.semaforo, 2, i))
        por_disciplina = {x.disciplina_id: x for x in aluno.disciplinas}
        for j, info in enumerate(disciplinas):
            celula = por_disciplina.get(info.id)
            if celula is None:
                linha.append("—")
                continue
            linha.append(nota(celula.media) + MARCADOR[celula.semaforo])
            if celula.semaforo in ("vermelho", "amarelo"):
                extra.append(_fundo(celula.semaforo, len(fixas) + j, i))
        linhas.append(linha)

    h: list[Flowable] = [par("Alunos", "secao")]
    h.append(_tabela(linhas, [*fixas, *([largura_disc] * len(disciplinas))], extra))
    h.append(Spacer(1, 3))
    h.append(
        par(
            'Notas por disciplina: "!" risco alto, "*" atenção, sem marca: adequado (o fundo '
            f"colorido repete a informação). Média e frequência: {ROTULO_RECORTE[p.recorte]}.",
            "pequeno",
        )
    )
    if p.alunos_inativos:
        inativos = "; ".join(
            f"{x.nome} ({ROTULO_SITUACAO[x.situacao].lower()})" for x in p.alunos_inativos
        )
        h.append(par(f"Matrículas inativas: {inativos}.", "pequeno"))
    return h


def _secao_disciplinas(p: PainelTurmaOut, largura: float) -> list[Flowable]:
    criticas = [x for x in p.disciplinas_criticas if x.percentual_abaixo is not None]
    if not criticas:
        return []
    h: list[Flowable] = [
        CondPageBreak(60 * mm),
        par("Disciplinas críticas — % de alunos abaixo da média mínima", "secao"),
        _grafico_barras([(x.nome, x.percentual_abaixo or 0.0) for x in criticas], largura * 0.62),
        Spacer(1, 4),
    ]
    linhas: list[list[Any]] = [
        cabecalhos(
            "Disciplina",
            "Professor(a)",
            "Média",
            "% abaixo",
            "Abaixo / avaliados",
            "Freq. média",
            "Em risco alto",
        )
    ]
    for critica in p.disciplinas_criticas:
        linhas.append(
            [
                par(critica.nome, "celula"),
                par(critica.professor_nome or "—", "celula"),
                nota(critica.media),
                pct(critica.percentual_abaixo, 0),
                f"{critica.abaixo_media} / {critica.alunos_avaliados}",
                pct(critica.frequencia_media),
                str(critica.alunos_vermelho),
            ]
        )
    larguras = [130, 150, 50, 55, 80, 60, 60]
    h.append(_tabela(linhas, larguras, [("ALIGN", (2, 1), (-1, -1), "RIGHT")]))
    return h


def _secao_quedas(p: PainelTurmaOut, largura: float) -> list[Flowable]:
    if not p.quedas:
        return []
    linhas: list[list[Any]] = [cabecalhos("Aluno", "Disciplina", "Ocorrência")]
    for queda in p.quedas:
        linhas.append(
            [
                par(queda.aluno_nome, "celula"),
                par(queda.disciplina_nome, "celula"),
                par(queda.descricao, "celula"),
            ]
        )
    return [
        CondPageBreak(40 * mm),
        par("Quedas bruscas", "secao"),
        _tabela(linhas, [170, 110, largura - 280]),
    ]


def _linhas_assinatura(esquerda: str, direita: str, larguras: Sequence[float]) -> Table:
    tabela = Table(
        [["", "", ""], [par(esquerda, "pequeno"), "", par(direita, "pequeno")]],
        colWidths=list(larguras),
        hAlign="LEFT",
    )
    tabela.setStyle(
        TableStyle(
            [
                ("LINEABOVE", (0, 1), (0, 1), 0.6, TINTA_2),
                ("LINEABOVE", (2, 1), (2, 1), 0.6, TINTA_2),
                ("TOPPADDING", (0, 0), (-1, 0), 16),
            ]
        )
    )
    return tabela


def _secao_ata(c: ConselhoDetalheOut, largura: float) -> list[Flowable]:
    abertos = sum(1 for e in c.encaminhamentos if e.status in ABERTOS)
    h: list[Flowable] = [
        CondPageBreak(50 * mm),
        par("Ata do Conselho de Classe", "secao"),
        par("Observações gerais"),
        par(c.observacoes_gerais or "Nenhuma observação registrada.", "subtitulo"),
        Spacer(1, 6),
        par(f"Encaminhamentos: {len(c.encaminhamentos)} registrado(s), {abertos} em aberto."),
    ]
    if c.encaminhamentos:
        linhas: list[list[Any]] = [
            cabecalhos("Aluno", "Tipo", "Descrição", "Responsável", "Prazo", "Status")
        ]
        for e in sorted(c.encaminhamentos, key=lambda x: (x.aluno_nome, x.id)):
            linhas.append(
                [
                    par(e.aluno_nome, "celula"),
                    par(ROTULO_TIPO_ENC[e.tipo], "celula"),
                    par(e.descricao, "celula"),
                    par(e.responsavel_nome or "—", "celula"),
                    data_curta(e.prazo),
                    par(ROTULO_STATUS_ENC[e.status], "celula"),
                ]
            )
        larguras = [140, 100, largura - 475, 110, 55, 70]
        h.append(Spacer(1, 3))
        h.append(_tabela(linhas, larguras, [("VALIGN", (0, 1), (-1, -1), "TOP")]))
    h.append(Spacer(1, 18))
    assinaturas = _linhas_assinatura("Direção / coordenação", "Registro da ata", [200, 80, 200])
    h.append(KeepTogether([assinaturas]))
    return h


# ------------------------------------------------------------------ ficha individual
def ficha_aluno_pdf(f: FichaAlunoOut, meta: Metadados) -> bytes:
    tamanho = A4
    largura = tamanho[0] - 28 * mm
    pr = f.parametros
    h: list[Flowable] = []
    if meta.instituicao:
        h.append(par(meta.instituicao, "subtitulo"))
    h.append(par("Ficha individual do estudante", "subtitulo"))
    h.append(par(f.aluno.nome, "nome"))
    partes = [
        f"Matrícula {f.aluno.matricula_sige}",
        f"Nº {f.numero_chamada}" if f.numero_chamada is not None else None,
        f"Turma {f.turma.nome}",
        f"Ano letivo {f.turma.ano_letivo}",
        f"Matrícula {ROTULO_SITUACAO[f.situacao].lower()}" if f.situacao != "ativa" else None,
    ]
    h.append(par(" · ".join(x for x in partes if x), "subtitulo"))
    if f.aluno.nome_social and f.aluno.nome_civil != f.aluno.nome:
        h.append(par(f"Nome civil: {f.aluno.nome_civil}", "pequeno"))
    if f.aluno.responsavel_nome:
        h.append(par(f"Responsável: {f.aluno.responsavel_nome}", "subtitulo"))
    h.append(Spacer(1, 6))

    r = f.resumo
    periodo = next((x.nome for x in f.periodos if x.ordem == f.periodo_referencia), "—")
    h.append(
        _kpis(
            [
                ("Situação geral", ROTULO_SEMAFORO[r.semaforo], f"referência: {periodo}"),
                ("Média geral", nota(r.media_geral), f"mínima {nota(pr.media_minima)}"),
                (
                    "Frequência",
                    pct(r.frequencia_geral),
                    f"mínima {pct(pr.frequencia_minima, 0)}",
                ),
                (
                    "Disciplinas em risco",
                    str(r.disciplinas_vermelho),
                    f"{r.disciplinas_amarelo} em atenção",
                ),
            ],
            largura,
        )
    )
    if r.quadrante:
        h.append(Spacer(1, 3))
        h.append(par(f"Perfil (média × frequência): {ROTULO_QUADRANTE[r.quadrante]}.", "pequeno"))

    pontos = [q.descricao for q in f.quedas] + list(r.motivos)
    if pontos:
        h.append(par("Pontos de atenção", "secao"))
        h.extend(par_html(f"•&nbsp;&nbsp;{t(ponto)}") for ponto in pontos[:14])
        if len(pontos) > 14:
            h.append(par(f"… e mais {len(pontos) - 14} ponto(s).", "pequeno"))

    if f.evolucao:
        h.append(CondPageBreak(65 * mm))
        h.append(par("Evolução por período", "secao"))
        h.append(
            _grafico_linhas(
                [e.periodo_nome for e in f.evolucao],
                [e.media_aluno for e in f.evolucao],
                [e.media_turma for e in f.evolucao],
                pr.media_minima,
                largura,
            )
        )

    h.extend(_secao_disciplinas_ficha(f, largura))
    h.extend(_secao_encaminhamentos_ficha(f, largura))
    return _renderizar(_Pagina(f"Ficha individual - {f.aluno.nome}", meta, tamanho), h)


def _secao_disciplinas_ficha(f: FichaAlunoOut, largura: float) -> list[Flowable]:
    periodos = f.periodos
    titulos = ["Disciplina", *(f"{x.ordem}º" for x in periodos), "Média", "Faltas", "Freq."]
    linhas: list[list[Any]] = [cabecalhos(*titulos, "Situação")]
    coluna_situacao = len(titulos)
    extra: list[tuple[Any, ...]] = [("ALIGN", (1, 1), (-2, -1), "RIGHT")]
    for i, disc in enumerate(f.disciplinas, start=1):
        por_periodo = {lanc.periodo: lanc for lanc in disc.lancamentos}
        notas = []
        for periodo in periodos:
            lanc = por_periodo.get(periodo.ordem)
            notas.append(nota(lanc.nota_efetiva) if lanc else "—")
        rd = disc.resumo
        faltas = str(rd.faltas)
        if rd.limite_faltas is not None:
            faltas += f" / {rd.limite_faltas}"
        nome = f"<b>{t(disc.nome)}</b>"
        if disc.professor_nome:
            nome += f"<br/><font size=6.5 color='#5c5c5c'>{t(disc.professor_nome)}</font>"
        linhas.append(
            [
                par_html(nome, "celula"),
                *notas,
                nota(rd.media),
                faltas,
                pct(rd.frequencia),
                _situacao(rd.semaforo),
            ]
        )
        extra.append(_fundo(rd.semaforo, coluna_situacao, i))
    largura_periodo = 30.0
    fixas = [40.0, 48.0, 44.0, 62.0]
    primeira = largura - len(periodos) * largura_periodo - sum(fixas)
    larguras = [primeira, *([largura_periodo] * len(periodos)), *fixas]
    return [
        CondPageBreak(50 * mm),
        par("Disciplinas", "secao"),
        _tabela(linhas, larguras, extra),
        Spacer(1, 3),
        par(
            "Notas por período já consideram a recuperação, quando houver. "
            "Faltas: registradas / limite anual.",
            "pequeno",
        ),
    ]


def _secao_encaminhamentos_ficha(f: FichaAlunoOut, largura: float) -> list[Flowable]:
    h: list[Flowable] = [CondPageBreak(35 * mm), par("Encaminhamentos dos conselhos", "secao")]
    if not f.encaminhamentos:
        h.append(par("Nenhum encaminhamento registrado.", "subtitulo"))
        return h
    linhas: list[list[Any]] = [
        cabecalhos("Conselho", "Encaminhamento", "Responsável", "Prazo", "Status", "Eficácia")
    ]
    for e in f.encaminhamentos:
        tipo = ROTULO_TIPO_ENC.get(e.tipo, e.tipo)
        linhas.append(
            [
                par(f"{e.turma_nome} · {e.periodo_nome}", "celula"),
                par_html(f"<b>{t(tipo)}</b><br/>{t(e.descricao)}", "celula"),
                par(e.responsavel_nome or "—", "celula"),
                data_curta(e.prazo),
                par(ROTULO_STATUS_ENC.get(e.status, e.status), "celula"),
                par(ROTULO_EFICACIA.get(e.eficacia, e.eficacia), "celula"),
            ]
        )
    larguras = [78, largura - 341, 85, 50, 58, 70]
    h.append(_tabela(linhas, larguras, [("VALIGN", (0, 1), (-1, -1), "TOP")]))
    return h


# ------------------------------------------------------------------ carta de convocação
@dataclass(frozen=True)
class DadosConvocacao:
    data: date
    horario: str
    local: str
    assinatura: str
    cargo: str
    mensagem: str | None = None
    pontos: list[str] = field(default_factory=list)


def pontos_da_convocacao(f: FichaAlunoOut, limite: int = 8) -> list[str]:
    """Assuntos a tratar, em linguagem para a família (sem o jargão do painel)."""
    pr = f.parametros
    pontos: list[str] = []
    frequencia = f.resumo.frequencia_geral
    if frequencia is not None and frequencia < pr.frequencia_alerta:
        pontos.append(
            f"Frequência geral de {pct(frequencia)} "
            f"(mínimo exigido: {pct(pr.frequencia_minima, 0)})."
        )
    abaixo = [
        d for d in f.disciplinas if d.resumo.media is not None and d.resumo.media < pr.media_minima
    ]
    for disc in sorted(abaixo, key=lambda x: x.resumo.media or 0.0):
        pontos.append(
            f"{disc.nome}: média {nota(disc.resumo.media)} (mínima {nota(pr.media_minima)})."
        )
    for disc in f.disciplinas:
        restantes = disc.resumo.faltas_restantes
        if restantes is None or restantes > 2:
            continue
        if restantes < 0:
            pontos.append(f"{disc.nome}: limite de faltas ultrapassado.")
        else:
            pontos.append(f"{disc.nome}: restam {restantes} falta(s) até o limite anual.")
    if len(pontos) > limite:
        excedente = len(pontos) - limite
        pontos = [*pontos[:limite], f"Outros {excedente} ponto(s) serão tratados na reunião."]
    return pontos


def carta_convocacao_pdf(f: FichaAlunoOut, dados: DadosConvocacao, meta: Metadados) -> bytes:
    tamanho = A4
    margem = 22 * mm
    largura = tamanho[0] - 2 * margem
    h: list[Flowable] = [
        par(meta.instituicao or "Unidade escolar", "carta_centro"),
        par("CONVOCAÇÃO DE RESPONSÁVEL", "subtitulo"),
        Spacer(1, 4),
    ]
    regua = Table([[""]], colWidths=[largura])
    regua.setStyle(TableStyle([("LINEABOVE", (0, 0), (-1, -1), 0.8, MARCA)]))
    h.append(regua)
    h.append(par(data_extenso(meta.gerado_em.date()) + ".", "carta_direita"))
    h.append(Spacer(1, 10))

    responsavel = f.aluno.responsavel_nome
    saudacao = f"Prezado(a) {responsavel}," if responsavel else "Prezado(a) responsável,"
    h.append(par(saudacao, "carta"))
    h.append(
        par_html(
            "Convidamos V. Sa., responsável pelo(a) estudante "
            f"<b>{t(f.aluno.nome)}</b> (matrícula {t(f.aluno.matricula_sige)}), da turma "
            f"<b>{t(f.turma.nome)}</b>, para uma reunião com a equipe pedagógica a fim de "
            "conversarmos sobre o acompanhamento escolar do(a) estudante.",
            "carta",
        )
    )
    quadro = Table(
        [
            [par("Data", "kpi_rotulo"), par("Horário", "kpi_rotulo"), par("Local", "kpi_rotulo")],
            [
                par(f"{data_curta(dados.data)} ({dia_semana(dados.data)})"),
                par(dados.horario),
                par(dados.local),
            ],
        ],
        colWidths=[largura * 0.34, largura * 0.18, largura * 0.48],
    )
    quadro.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 0.8, BORDA),
                ("BACKGROUND", (0, 0), (-1, -1), PLANO),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    h.append(quadro)
    h.append(Spacer(1, 10))
    if dados.pontos:
        h.append(par("Assuntos a tratar:", "carta"))
        h.extend(par_html(f"•&nbsp;&nbsp;{t(ponto)}", "carta") for ponto in dados.pontos)
    if dados.mensagem:
        h.append(par(dados.mensagem, "carta"))
    h.append(
        par(
            "Sua presença é muito importante. Caso não possa comparecer na data indicada, "
            "pedimos que entre em contato com a escola para combinarmos outro horário.",
            "carta",
        )
    )
    h.append(par("Atenciosamente,", "carta"))
    h.append(Spacer(1, 26))
    assinatura = Table(
        [[par(dados.assinatura)], [par(dados.cargo, "pequeno")]], colWidths=[220], hAlign="LEFT"
    )
    assinatura.setStyle(TableStyle([("LINEABOVE", (0, 0), (0, 0), 0.6, TINTA_2)]))
    h.append(assinatura)

    # Canhoto de ciência, para recortar e devolver à escola.
    corte = " ".join(["-"] * 22)
    h.append(Spacer(1, 24))
    h.append(par(f"{corte}   recortar e devolver à escola   {corte}", "pequeno"))
    h.append(Spacer(1, 6))
    h.append(par("CIÊNCIA DA CONVOCAÇÃO"))
    h.append(
        par(
            f"Declaro que recebi a convocação para a reunião de {data_curta(dados.data)}, às "
            f"{dados.horario}, referente ao(à) estudante {f.aluno.nome} ({f.turma.nome})."
        )
    )
    h.append(Spacer(1, 4))
    canhoto = _linhas_assinatura("Assinatura do responsável", "Data", [260, 40, 120])
    h.append(KeepTogether([canhoto]))

    pagina = _Pagina(
        f"Convocação - {f.aluno.nome}",
        meta,
        tamanho,
        interno=False,
        margem=margem,
    )
    return _renderizar(pagina, h)
