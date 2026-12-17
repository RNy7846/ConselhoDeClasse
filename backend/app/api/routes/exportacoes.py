"""Exportações: dossiê da turma, ata do conselho, ficha individual, carta de convocação,
planilhas da turma e dos encaminhamentos.

Toda exportação contém dados nominais de estudantes, então cada uma:
1. aplica o mesmo escopo das telas (403/404 iguais aos do painel);
2. registra na auditoria LGPD quem exportou o quê, em qual formato e com quais filtros
   (nunca o conteúdo do documento);
3. responde como anexo com `Cache-Control: no-store`, para não ficar em cache de navegador
   ou proxy.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request, Response

from app.api.deps import Config, Db, GestaoOuCoordenacao, UsuarioAtual, ip_cliente, user_agent
from app.core.errors import ErroApi
from app.exports.comum import Metadados, agora, nome_arquivo
from app.exports.pdf import (
    AtaConselho,
    DadosConvocacao,
    carta_convocacao_pdf,
    dossie_turma_pdf,
    ficha_aluno_pdf,
    pontos_da_convocacao,
)
from app.exports.planilhas import (
    planilha_encaminhamentos_csv,
    planilha_encaminhamentos_xlsx,
    planilha_turma_csv,
    planilha_turma_xlsx,
)
from app.models.enums import AcaoAuditoria, StatusEncaminhamento
from app.models.user import User
from app.schemas.exportacoes import ConvocacaoIn
from app.schemas.painel import Recorte
from app.services.audit import registrar_auditoria
from app.services.configuracao import obter_parametros
from app.services.conselho import (
    FiltroEncaminhamentos,
    base_do_conselho,
    conselho_detalhe_out,
    listar_encaminhamentos,
    obter_conselho,
)
from app.services.consultas import ficha_do_aluno, painel_da_turma
from app.services.escopo import resolver_escopo
from app.services.painel import montar_painel_turma, parametros_analiticos

router = APIRouter(prefix="/exportacoes", tags=["Exportações"])

Periodo = Annotated[int | None, Query(ge=1, le=6)]
IdOpcional = Annotated[int | None, Query(gt=0)]
FormatoPlanilha = Literal["xlsx", "csv"]

TIPOS = {
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "text/csv; charset=utf-8",
}


async def _metadados(db: Db, settings: Config, usuario: User) -> Metadados:
    inst = await obter_parametros(db, settings)
    return Metadados(instituicao=inst.nome_instituicao, gerado_por=usuario.nome, gerado_em=agora())


async def _entregar(
    request: Request,
    db: Db,
    usuario: User,
    *,
    conteudo: bytes,
    formato: str,
    nome: str,
    documento: str,
    recurso_tipo: str,
    recurso_id: int | None,
    detalhes: dict[str, Any],
) -> Response:
    """Registra a exportação na auditoria (após gerar com sucesso) e devolve o anexo."""
    registrar_auditoria(
        db,
        acao=AcaoAuditoria.EXPORTACAO,
        usuario=usuario,
        recurso_tipo=recurso_tipo,
        recurso_id=recurso_id,
        contem_dados_nominais=True,
        detalhes={"documento": documento, "formato": formato, "arquivo": nome, **detalhes},
        ip=ip_cliente(request),
        user_agent=user_agent(request),
    )
    await db.commit()
    return Response(
        content=conteudo,
        media_type=TIPOS[formato],
        headers={
            # `nome_arquivo` só gera ASCII seguro: dispensa `filename*`.
            "Content-Disposition": f'attachment; filename="{nome}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ------------------------------------------------------------------ turma
@router.get("/turmas/{turma_id}/dossie.pdf")
async def dossie_turma(
    turma_id: int,
    request: Request,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    periodo: Periodo = None,
    recorte: Recorte = "acumulado",
) -> Response:
    """Dossiê da turma em PDF (paisagem): indicadores, alunos × disciplinas, críticas, quedas."""
    painel = await painel_da_turma(db, usuario, settings, turma_id, periodo, recorte)
    meta = await _metadados(db, settings, usuario)
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=dossie_turma_pdf(painel, meta),
        formato="pdf",
        nome=nome_arquivo("dossie", painel.turma.nome, extensao="pdf", quando=meta.gerado_em),
        documento="dossie_turma",
        recurso_tipo="turma",
        recurso_id=turma_id,
        detalhes={
            "periodo": painel.periodo_referencia,
            "recorte": recorte,
            "alunos": len(painel.alunos),
        },
    )


@router.get("/turmas/{turma_id}/planilha.{formato}")
async def planilha_turma(
    turma_id: int,
    formato: FormatoPlanilha,
    request: Request,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    periodo: Periodo = None,
    recorte: Recorte = "acumulado",
) -> Response:
    """Alunos da turma com médias, frequências e situação por disciplina (Excel ou CSV)."""
    painel = await painel_da_turma(db, usuario, settings, turma_id, periodo, recorte)
    meta = await _metadados(db, settings, usuario)
    conteudo = (
        planilha_turma_xlsx(painel, meta) if formato == "xlsx" else planilha_turma_csv(painel)
    )
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=conteudo,
        formato=formato,
        nome=nome_arquivo("turma", painel.turma.nome, extensao=formato, quando=meta.gerado_em),
        documento="planilha_turma",
        recurso_tipo="turma",
        recurso_id=turma_id,
        detalhes={
            "periodo": painel.periodo_referencia,
            "recorte": recorte,
            "alunos": len(painel.alunos),
        },
    )


# ------------------------------------------------------------------ conselho
@router.get("/conselhos/{conselho_id}/ata.pdf")
async def ata_conselho(
    conselho_id: int, request: Request, usuario: UsuarioAtual, db: Db, settings: Config
) -> Response:
    """Ata do conselho: dossiê da turma no período do conselho + observações e encaminhamentos.

    Conselho concluído usa os dados congelados no snapshot da conclusão (como a pauta).
    """
    escopo = await resolver_escopo(db, usuario)
    conselho = await obter_conselho(db, conselho_id, escopo)
    base, congelada = await base_do_conselho(db, escopo, conselho)
    inst = await obter_parametros(db, settings)
    painel = montar_painel_turma(
        base,
        conselho.turma_id,
        parametros_analiticos(inst),
        conselho.periodo.ordem,
        "acumulado",
        None,
    )
    detalhe = conselho_detalhe_out(conselho)
    meta = await _metadados(db, settings, usuario)
    nome = nome_arquivo(
        "ata-conselho",
        f"{painel.turma.nome} {conselho.periodo.nome}",
        extensao="pdf",
        quando=meta.gerado_em,
    )
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=dossie_turma_pdf(painel, meta, AtaConselho(detalhe, congelada)),
        formato="pdf",
        nome=nome,
        documento="ata_conselho",
        recurso_tipo="conselho",
        recurso_id=conselho_id,
        detalhes={
            "turma_id": conselho.turma_id,
            "status": conselho.status.value,
            "dados_congelados": congelada,
            "encaminhamentos": len(detalhe.encaminhamentos),
        },
    )


# ------------------------------------------------------------------ aluno
@router.get("/alunos/{aluno_id}/ficha.pdf")
async def ficha_pdf(
    aluno_id: int,
    request: Request,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    turma_id: IdOpcional = None,
    ano_letivo: Annotated[int | None, Query(ge=2000, le=2100)] = None,
) -> Response:
    """Ficha individual do estudante (mesmo conteúdo e escopo da tela da ficha)."""
    ficha = await ficha_do_aluno(db, usuario, settings, aluno_id, turma_id, ano_letivo)
    meta = await _metadados(db, settings, usuario)
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=ficha_aluno_pdf(ficha, meta),
        formato="pdf",
        nome=nome_arquivo("ficha", ficha.aluno.nome, extensao="pdf", quando=meta.gerado_em),
        documento="ficha_aluno",
        recurso_tipo="aluno",
        recurso_id=aluno_id,
        detalhes={"turma_id": ficha.turma.id, "ano_letivo": ficha.turma.ano_letivo},
    )


@router.post("/alunos/{aluno_id}/convocacao.pdf")
async def convocacao_pdf(
    aluno_id: int,
    payload: ConvocacaoIn,
    request: Request,
    usuario: GestaoOuCoordenacao,
    db: Db,
    settings: Config,
) -> Response:
    """Carta de convocação dos responsáveis (gestão e coordenação: usa o nome do responsável)."""
    ficha = await ficha_do_aluno(db, usuario, settings, aluno_id, payload.turma_id)
    if ficha.situacao != "ativa":
        raise ErroApi(
            409, "A matrícula do estudante nesta turma não está ativa.", "matricula_inativa"
        )
    dados = DadosConvocacao(
        data=payload.data,
        horario=payload.horario,
        local=payload.local,
        assinatura=payload.assinatura,
        cargo=payload.cargo,
        mensagem=payload.mensagem,
        pontos=pontos_da_convocacao(ficha) if payload.incluir_pontos else [],
    )
    meta = await _metadados(db, settings, usuario)
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=carta_convocacao_pdf(ficha, dados, meta),
        formato="pdf",
        nome=nome_arquivo("convocacao", ficha.aluno.nome, extensao="pdf", quando=meta.gerado_em),
        documento="carta_convocacao",
        recurso_tipo="aluno",
        recurso_id=aluno_id,
        # Só metadados: nada do texto da carta nem do nome do responsável.
        detalhes={
            "turma_id": ficha.turma.id,
            "data_reuniao": payload.data.isoformat(),
            "com_pontos": bool(dados.pontos),
        },
    )


# ------------------------------------------------------------------ encaminhamentos
@router.get("/encaminhamentos.{formato}")
async def planilha_encaminhamentos(
    formato: FormatoPlanilha,
    request: Request,
    usuario: UsuarioAtual,
    db: Db,
    settings: Config,
    status: Annotated[list[StatusEncaminhamento] | None, Query(max_length=4)] = None,
    turma_id: IdOpcional = None,
    aluno_id: IdOpcional = None,
    ano_letivo: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    apenas_vencidos: bool = False,
) -> Response:
    """Encaminhamentos de todos os conselhos visíveis, com os filtros da tela Relatórios."""
    filtro = FiltroEncaminhamentos(
        status, turma_id, aluno_id, ano_letivo, apenas_vencidos, limite=5000
    )
    itens = await listar_encaminhamentos(db, await resolver_escopo(db, usuario), filtro)
    filtros = {
        "status": [s.value for s in status or []],
        "turma_id": turma_id,
        "aluno_id": aluno_id,
        "ano_letivo": ano_letivo,
        "apenas_vencidos": apenas_vencidos,
    }
    meta = await _metadados(db, settings, usuario)
    if formato == "xlsx":
        descricao = _descrever_filtros(filtros)
        conteudo = planilha_encaminhamentos_xlsx(itens, meta, descricao)
    else:
        conteudo = planilha_encaminhamentos_csv(itens)
    return await _entregar(
        request,
        db,
        usuario,
        conteudo=conteudo,
        formato=formato,
        nome=nome_arquivo("encaminhamentos", extensao=formato, quando=meta.gerado_em),
        documento="planilha_encaminhamentos",
        recurso_tipo="encaminhamentos",
        recurso_id=None,
        detalhes={"filtros": {k: v for k, v in filtros.items() if v}, "registros": len(itens)},
    )


def _descrever_filtros(filtros: dict[str, Any]) -> str:
    partes = []
    if filtros["status"]:
        partes.append("status: " + ", ".join(filtros["status"]))
    for chave in ("turma_id", "aluno_id", "ano_letivo"):
        if filtros[chave]:
            partes.append(f"{chave.replace('_', ' ')}: {filtros[chave]}")
    if filtros["apenas_vencidos"]:
        partes.append("apenas vencidos")
    return "; ".join(partes) or "nenhum (todos os encaminhamentos visíveis)"
