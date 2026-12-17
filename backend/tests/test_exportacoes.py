from __future__ import annotations

import base64
import csv
import io
import re
import zlib
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
from openpyxl import load_workbook
from sqlalchemy import select

from app.exports.comum import (
    celula_segura,
    data_curta,
    data_extenso,
    data_local,
    nome_arquivo,
    numero,
    slug,
    texto_pdf,
)
from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria, PerfilUsuario, SituacaoMatricula
from scraper.mock import MockSigeCollector
from tests.conftest import Api, FabricaApi, popular_com_mock
from tests.test_api_conselhos import criar_conselho, encaminhamento, periodos
from tests.test_api_painel import alunos_da_turma, ids

HOJE = date.today().isoformat()


# ------------------------------------------------------------------ utilidades
def texto_do_pdf(conteudo: bytes) -> str:
    """Texto visível de um PDF do ReportLab: fluxos ASCII85 + Flate, strings em cp1252."""
    partes: list[str] = []
    for fluxo in re.findall(rb"stream\r?\n(.*?)endstream", conteudo, re.S):
        try:
            dados = zlib.decompress(base64.a85decode(fluxo.strip().removesuffix(b"~>")))
        except (ValueError, zlib.error):
            continue
        for literal in re.findall(rb"\(((?:\\.|[^\\)])*)\)\s*Tj", dados, re.S):
            bruto = re.sub(
                rb"\\([0-7]{1,3}|.)",
                lambda m: bytes([int(m.group(1), 8)]) if m.group(1)[:1].isdigit() else m.group(1),
                literal,
            )
            partes.append(bruto.decode("cp1252"))
    return " ".join(partes)


def checar_anexo(r: httpx.Response, tipo: str, prefixo: str, extensao: str) -> None:
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith(tipo)
    assert r.headers["cache-control"] == "no-store"
    disposicao = r.headers["content-disposition"]
    assert re.fullmatch(rf'attachment; filename="{prefixo}[a-z0-9_-]*\.{extensao}"', disposicao)
    assert disposicao.isascii()


async def exportacoes(api: Api) -> list[AuditLog]:
    async with api.sm() as s:
        consulta = select(AuditLog).where(AuditLog.acao == AcaoAuditoria.EXPORTACAO)
        return list(await s.scalars(consulta.order_by(AuditLog.id)))


def ler_csv(conteudo: bytes) -> list[list[str]]:
    assert conteudo.startswith(b"\xef\xbb\xbf")  # BOM: acentos corretos no Excel pt-BR
    return list(csv.reader(io.StringIO(conteudo.decode("utf-8-sig")), delimiter=";"))


# ------------------------------------------------------------------ formatação
def test_formatacao_pt_br() -> None:
    assert numero(6.25) == "6,2" or numero(6.25) == "6,3"
    assert numero(None) == "—"
    assert data_extenso(date(2026, 3, 1)) == "1 de março de 2026"
    assert texto_pdf("8,1 → 3,6 (≥ 5) −2") == "8,1 para 3,6 (>= 5) -2"
    assert texto_pdf("emoji 😀 ok") == "emoji ? ok"
    assert slug("2º Ano B — Química") == "2o-ano-b-quimica"
    assert slug("***") == "documento"
    quando = datetime(2026, 12, 16, 10, 0)
    assert nome_arquivo("ficha", "Ana Lúcia", extensao="pdf", quando=quando) == (
        "ficha_ana-lucia_2026-12-16.pdf"
    )
    # O banco guarda UTC: 01:30 do dia 17 em UTC ainda é dia 16 no horário de Brasília.
    madrugada_utc = datetime(2026, 12, 17, 1, 30, tzinfo=UTC)
    assert data_local(madrugada_utc) == date(2026, 12, 16)
    assert data_curta(madrugada_utc) == "16/12/2026"


def test_neutraliza_formulas() -> None:
    for perigoso in ("=1+1", "+SOMA(A1)", "-2+3", "@cmd", "\t=x"):
        assert celula_segura(perigoso) == "'" + perigoso
    assert celula_segura("Ana") == "Ana"
    assert celula_segura(-3.5) == -3.5  # números passam intactos
    assert celula_segura(None) is None


# ------------------------------------------------------------------ turma
async def test_dossie_e_planilhas_da_turma(
    fabrica_api: FabricaApi, gabarito: MockSigeCollector
) -> None:
    api = await fabrica_api(nome_instituicao="Escola Estadual Modelo")
    await popular_com_mock(api.sm)
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    turma = i["turma:1A"]
    ativos = [
        a.nome_exibicao
        for a, m in await alunos_da_turma(api, turma)
        if m.situacao is SituacaoMatricula.ATIVA
    ]

    r = await api.client.get(f"/api/exportacoes/turmas/{turma}/dossie.pdf", headers=gestor)
    checar_anexo(r, "application/pdf", "dossie_1o-ano-a_", "pdf")
    assert r.content.startswith(b"%PDF-")
    texto = texto_do_pdf(r.content)
    assert "Dossiê da turma — 1º Ano A" in texto
    assert "Escola Estadual Modelo" in texto
    assert "Página 1 de" in texto and "LGPD" in texto
    assert "Gerado por Gestor" in texto
    assert all(nome in texto for nome in ativos[:5])

    r = await api.client.get(f"/api/exportacoes/turmas/{turma}/planilha.xlsx", headers=gestor)
    checar_anexo(r, "application/vnd.openxmlformats", "turma_1o-ano-a_", "xlsx")
    assert r.content.startswith(b"PK")
    livro = load_workbook(io.BytesIO(r.content))
    assert livro.sheetnames == ["Alunos", "Disciplinas", "Quedas bruscas", "Sobre"]
    alunos = livro["Alunos"]
    assert alunos.max_row == len(ativos) + 1
    cabecalho = [c.value for c in alunos[1]]
    assert cabecalho[:4] == ["Nº", "Aluno", "Matrícula", "Situação"]
    assert "Matemática - média" in cabecalho
    assert {c.value for c in alunos["B"][1:]} == set(ativos)
    sobre = {linha[0].value: linha[1].value for linha in livro["Sobre"].iter_rows()}
    assert sobre["Instituição"] == "Escola Estadual Modelo" and sobre["Turma"] == "1º Ano A"

    r = await api.client.get(
        f"/api/exportacoes/turmas/{turma}/planilha.csv",
        headers=gestor,
        params={"periodo": 2, "recorte": "periodo"},
    )
    checar_anexo(r, "text/csv", "turma_1o-ano-a_", "csv")
    linhas = ler_csv(r.content)
    assert linhas[0][:3] == ["Nº", "Aluno", "Matrícula"]
    assert len(linhas) == len(ativos) + 1
    medias = [linha[4] for linha in linhas[1:] if linha[4]]
    assert medias and all("." not in m for m in medias)  # vírgula decimal
    assert any("," in m for m in medias)

    formato_invalido = await api.client.get(
        f"/api/exportacoes/turmas/{turma}/planilha.ods", headers=gestor
    )
    assert formato_invalido.status_code == 422

    registros = await exportacoes(api)
    assert [(x.detalhes or {}).get("documento") for x in registros] == [
        "dossie_turma",
        "planilha_turma",
        "planilha_turma",
    ]
    ultimo = registros[-1]
    assert ultimo.contem_dados_nominais and ultimo.recurso_tipo == "turma"
    assert ultimo.recurso_id == str(turma) and ultimo.usuario_email == "gestor@escola.local"
    assert ultimo.detalhes is not None
    assert ultimo.detalhes["formato"] == "csv" and ultimo.detalhes["periodo"] == 2
    assert ultimo.detalhes["recorte"] == "periodo" and ultimo.detalhes["alunos"] == len(ativos)
    assert ultimo.detalhes["arquivo"].endswith(".csv")


async def test_professor_exporta_somente_o_proprio_escopo(
    api: Api, gabarito: MockSigeCollector
) -> None:
    i = await ids(api)
    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": i["turma:2A"], "disciplina_id": i["disc:MAT"]}],
    )
    proibido = await api.client.get(
        f"/api/exportacoes/turmas/{i['turma:1A']}/dossie.pdf", headers=prof
    )
    assert proibido.status_code == 403
    assert proibido.json()["detail"] == "Você não tem acesso a esta turma."
    inexistente = await api.client.get("/api/exportacoes/turmas/9999/planilha.csv", headers=prof)
    assert inexistente.status_code == 404

    r = await api.client.get(f"/api/exportacoes/turmas/{i['turma:2A']}/planilha.xlsx", headers=prof)
    assert r.status_code == 200, r.text
    cabecalho = [c.value for c in load_workbook(io.BytesIO(r.content))["Alunos"][1]]
    por_disciplina = [x for x in cabecalho if isinstance(x, str) and x.endswith(" - média")]
    assert por_disciplina == ["Matemática - média"]

    aluno, _ = (await alunos_da_turma(api, i["turma:2A"]))[0]
    r = await api.client.get(f"/api/exportacoes/alunos/{aluno.id}/ficha.pdf", headers=prof)
    assert r.status_code == 200, r.text
    texto = texto_do_pdf(r.content)
    assert aluno.nome_exibicao in texto and "Matemática" in texto
    assert "Português" not in texto  # disciplina fora do escopo
    assert aluno.responsavel_nome and aluno.responsavel_nome not in texto  # minimização LGPD

    outro, _ = (await alunos_da_turma(api, i["turma:1A"]))[0]
    fora = await api.client.get(f"/api/exportacoes/alunos/{outro.id}/ficha.pdf", headers=prof)
    assert fora.status_code in (403, 404)

    carta = await api.client.post(
        f"/api/exportacoes/alunos/{aluno.id}/convocacao.pdf",
        headers=prof,
        json={
            "data": HOJE,
            "horario": "14:00",
            "local": "Sala da coordenação",
            "assinatura": "Prof",
            "cargo": "Professor",
        },
    )
    assert carta.status_code == 403

    # Só as exportações concluídas entram na auditoria.
    registros = await exportacoes(api)
    assert [(x.detalhes or {}).get("documento") for x in registros] == [
        "planilha_turma",
        "ficha_aluno",
    ]
    assert all(x.usuario_email == "prof@escola.local" for x in registros)


async def test_sem_login_nao_exporta(api: Api) -> None:
    r = await api.client.get("/api/exportacoes/turmas/1/dossie.pdf")
    assert r.status_code == 401
    r = await api.client.get("/api/exportacoes/encaminhamentos.csv")
    assert r.status_code == 401


# ------------------------------------------------------------------ aluno
def dados_convocacao(**extra: Any) -> dict[str, Any]:
    return {
        "data": (date.today() + timedelta(days=7)).isoformat(),
        "horario": "14:30",
        "local": "Sala da coordenação pedagógica",
        "assinatura": "Maria Coordenadora",
        "cargo": "Coordenação pedagógica",
        **extra,
    }


async def test_ficha_e_convocacao(api: Api, gabarito: MockSigeCollector) -> None:
    i = await ids(api)
    coord = await api.novo_usuario_logado(
        "coord@escola.local", PerfilUsuario.COORDENACAO, escopos=[{"turma_id": i["turma:2B"]}]
    )
    aluno, _ = (await alunos_da_turma(api, i["turma:2B"]))[0]
    assert aluno.responsavel_nome

    r = await api.client.get(f"/api/exportacoes/alunos/{aluno.id}/ficha.pdf", headers=coord)
    checar_anexo(r, "application/pdf", "ficha_", "pdf")
    texto = texto_do_pdf(r.content)
    assert "Ficha individual do estudante" in texto
    assert aluno.nome_exibicao in texto and aluno.matricula_sige in texto
    assert f"Responsável: {aluno.responsavel_nome}" in texto
    assert "Evolução por período" in texto and "Disciplinas" in texto

    url = f"/api/exportacoes/alunos/{aluno.id}/convocacao.pdf"
    corpo = dados_convocacao(mensagem="Trazer o boletim impresso.")
    r = await api.client.post(url, headers=coord, json=corpo)
    checar_anexo(r, "application/pdf", "convocacao_", "pdf")
    texto = texto_do_pdf(r.content)
    assert f"Prezado(a) {aluno.responsavel_nome}," in texto
    assert "CONVOCAÇÃO DE RESPONSÁVEL" in texto and "14:30" in texto
    assert "Trazer o boletim impresso." in texto
    assert "Maria Coordenadora" in texto and "CIÊNCIA DA CONVOCAÇÃO" in texto

    sem_pontos = await api.client.post(
        url, headers=coord, json=dados_convocacao(incluir_pontos=False)
    )
    assert sem_pontos.status_code == 200
    assert "Assuntos a tratar" not in texto_do_pdf(sem_pontos.content)

    invalidos = [
        dados_convocacao(data=(date.today() - timedelta(days=1)).isoformat()),
        dados_convocacao(horario="25:00"),
        dados_convocacao(local=" "),
        dados_convocacao(mensagem="x" * 601),
        dados_convocacao(senha="nao-aceita"),  # campos extras são recusados
    ]
    for invalido in invalidos:
        resposta = await api.client.post(url, headers=coord, json=invalido)
        assert resposta.status_code == 422, invalido
        assert resposta.json()["codigo"] == "validacao"
    passado = await api.client.post(url, headers=coord, json=invalidos[0])
    assert "passado" in passado.json()["erros"][0]["mensagem"]

    registros = await exportacoes(api)
    assert [(x.detalhes or {}).get("documento") for x in registros] == [
        "ficha_aluno",
        "carta_convocacao",
        "carta_convocacao",
    ]
    carta = registros[1]
    assert carta.recurso_tipo == "aluno" and carta.recurso_id == str(aluno.id)
    assert carta.detalhes is not None and carta.detalhes["com_pontos"] is True
    # A auditoria guarda metadados, não o conteúdo da carta nem dados do responsável.
    registro = repr(carta.detalhes)
    assert aluno.responsavel_nome not in registro and "boletim" not in registro


# ------------------------------------------------------------------ conselho
async def test_ata_do_conselho(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    conselho = await criar_conselho(
        api, gestor, i["turma:2B"], p[3], observacoes_gerais="Turma agitada no 3º período."
    )
    aluno, _ = (await alunos_da_turma(api, i["turma:2B"]))[0]
    r = await api.client.post(
        f"/api/conselhos/{conselho['id']}/encaminhamentos",
        headers=gestor,
        json=encaminhamento(aluno.id),
    )
    assert r.status_code == 201, r.text

    r = await api.client.get(f"/api/exportacoes/conselhos/{conselho['id']}/ata.pdf", headers=gestor)
    checar_anexo(r, "application/pdf", "ata-conselho_2o-ano-b-", "pdf")
    texto = texto_do_pdf(r.content)
    assert "Conselho de Classe — 2º Ano B" in texto
    assert "Ata do Conselho de Classe" in texto
    assert "Turma agitada no 3º período." in texto
    assert "Monitoria de Matemática às terças." in texto
    assert "Dados atuais" in texto

    concluir = await api.client.patch(
        f"/api/conselhos/{conselho['id']}", headers=gestor, json={"status": "concluido"}
    )
    assert concluir.status_code == 200, concluir.text
    r = await api.client.get(f"/api/exportacoes/conselhos/{conselho['id']}/ata.pdf", headers=gestor)
    assert "Dados congelados na conclusão do conselho" in texto_do_pdf(r.content)

    inexistente = await api.client.get("/api/exportacoes/conselhos/999/ata.pdf", headers=gestor)
    assert inexistente.status_code == 404

    registros = await exportacoes(api)
    assert len(registros) == 2
    assert registros[-1].detalhes is not None
    assert registros[-1].detalhes["dados_congelados"] is True
    assert registros[-1].detalhes["encaminhamentos"] == 1


async def test_planilha_de_encaminhamentos(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    conselho = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    (a1, _), (a2, _) = (await alunos_da_turma(api, i["turma:1A"]))[:2]
    url = f"/api/conselhos/{conselho['id']}/encaminhamentos"
    for corpo in (
        encaminhamento(a1.id),
        # Texto digitado que pareça fórmula não pode ser executado pelo Excel.
        encaminhamento(a2.id, descricao='=HYPERLINK("http://exemplo.invalido","clique")'),
    ):
        r = await api.client.post(url, headers=gestor, json=corpo)
        assert r.status_code == 201, r.text

    r = await api.client.get("/api/exportacoes/encaminhamentos.csv", headers=gestor)
    checar_anexo(r, "text/csv", "encaminhamentos_", "csv")
    linhas = ler_csv(r.content)
    assert linhas[0][:4] == ["Turma", "Período", "Ano letivo", "Aluno"]
    assert len(linhas) == 3
    descricoes = {linha[5] for linha in linhas[1:]}
    assert '\'=HYPERLINK("http://exemplo.invalido","clique")' in descricoes
    assert {linha[9] for linha in linhas[1:]} == {"Pendente"}
    assert {linha[7] for linha in linhas[1:]} == {"30/10/2026"}

    r = await api.client.get("/api/exportacoes/encaminhamentos.xlsx", headers=gestor)
    checar_anexo(r, "application/vnd.openxmlformats", "encaminhamentos_", "xlsx")
    planilha = load_workbook(io.BytesIO(r.content))["Encaminhamentos"]
    valores = [c.value for c in planilha["F"][1:]]
    assert all(isinstance(v, str) and not v.startswith("=") for v in valores)
    assert planilha["H2"].number_format == "DD/MM/YYYY"

    vazio = await api.client.get(
        "/api/exportacoes/encaminhamentos.csv", headers=gestor, params={"status": "concluido"}
    )
    assert len(ler_csv(vazio.content)) == 1  # só o cabeçalho

    registros = await exportacoes(api)
    assert [x.detalhes["registros"] for x in registros if x.detalhes] == [2, 2, 0]
    assert registros[-1].detalhes is not None
    assert registros[-1].detalhes["filtros"] == {"status": ["concluido"]}
    assert all(x.recurso_tipo == "encaminhamentos" for x in registros)
