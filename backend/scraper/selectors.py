"""Mapa do portal SIGE: URLs, rotas da API interna, seletores CSS e nomes de campos.

>>> ESTE É O ÚNICO ARQUIVO A AJUSTAR QUANDO O PORTAL MUDAR. <<<
Todos os valores abaixo são EXEMPLOS plausíveis e precisam ser confirmados no portal real.
Guia passo a passo (DevTools, testes no Console, validação): README.md, seção
"Conectando ao SIGE real: inspeção com DevTools".

Como descobrir os valores (Chrome/Edge, com um usuário autorizado):
1. Abra o SIGE, pressione F12 → aba "Network/Rede", marque "Preserve log" e filtre por
   "Fetch/XHR".
2. Faça login normalmente. Na aba "Elements/Elementos", clique com o botão direito no campo
   de usuário → Copy → Copy selector, e preencha `SeletoresLogin`.
3. Navegue até a lista de turmas, o diário de uma disciplina, etc. Para cada requisição
   XHR que trouxer os dados em JSON, copie o caminho (sem o domínio) para `RotasApi`, trocando
   os identificadores por `{ano_letivo}`, `{turma_id}`, `{disciplina_id}`, `{periodo_id}`.
4. Na aba "Preview/Resposta" de cada requisição, veja os nomes dos campos e preencha
   `CAMPOS_API` (use pontos para campos aninhados: "curso.nome", "dados.0.id").
5. Se o portal NÃO tiver API JSON (páginas renderizadas no servidor), use
   `MODO_EXTRACAO = "html"` e preencha `TABELAS_HTML` com os seletores das tabelas.

Nunca coloque credenciais neste arquivo: elas são digitadas na tela de sincronização.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from scraper.parsing import sem_acentos

ModoExtracao = Literal["api", "html"]


@dataclass(frozen=True)
class SeletoresLogin:
    url_login: str = "/login"
    campo_usuario: str = "input[name='usuario'], input[name='username'], #usuario"
    campo_senha: str = "input[type='password']"
    botao_entrar: str = "button[type='submit'], input[type='submit']"
    # Algum elemento que só existe após o login bem-sucedido (menu, link "Sair"...).
    indicador_sucesso: str = "a[href*='logout'], a[href*='sair'], .usuario-logado"
    # Mensagem exibida quando usuário/senha estão errados.
    indicador_erro: str = ".alert-danger, .mensagem-erro, .error-message"
    indicador_captcha: str = (
        "iframe[src*='recaptcha'], .g-recaptcha, iframe[src*='hcaptcha'], img[src*='captcha']"
    )
    # Trecho da URL da página de login: redirecionamento para ela = sessão expirada.
    fragmento_url_login: str = "/login"


@dataclass(frozen=True)
class RotasApi:
    """Rotas relativas à URL base. Placeholders são preenchidos (e codificados) pelo coletor."""

    periodos: str = "/api/periodos-letivos?anoLetivo={ano_letivo}"
    turmas: str = "/api/turmas?anoLetivo={ano_letivo}"
    disciplinas: str = "/api/turmas/{turma_id}/disciplinas"
    alunos: str = "/api/turmas/{turma_id}/alunos"
    diario: str = "/api/turmas/{turma_id}/disciplinas/{disciplina_id}/diario?periodo={periodo_id}"


@dataclass(frozen=True)
class MapeamentoRecurso:
    """Como transformar a resposta JSON de uma rota em registros internos.

    lista:     caminho até a lista de itens ("" = a resposta já é a lista).
    campos:    campo interno → caminho dentro de cada item.
    cabecalho: campo interno → caminho a partir da RAIZ da resposta, copiado para todos os
               itens (ex.: "aulasDadas" informado uma vez para o diário inteiro).
    """

    lista: str = ""
    campos: dict[str, str] = field(default_factory=dict)
    cabecalho: dict[str, str] = field(default_factory=dict)


CAMPOS_API: dict[str, MapeamentoRecurso] = {
    "periodos": MapeamentoRecurso(
        campos={
            "codigo_sige": "id",
            "ordem": "numero",
            "nome": "descricao",
            "data_inicio": "dataInicio",
            "data_fim": "dataFim",
            "encerrado": "encerrado",
        }
    ),
    "turmas": MapeamentoRecurso(
        campos={
            "codigo_sige": "id",
            "nome": "descricao",
            "serie": "serie.descricao",
            "turno": "turno.descricao",
            "curso_codigo": "curso.id",
            "curso_nome": "curso.nome",
        }
    ),
    "disciplinas": MapeamentoRecurso(
        campos={
            "codigo_sige": "id",
            "nome": "nome",
            "area_conhecimento": "areaConhecimento",
            "professor_nome": "professor.nome",
            "carga_horaria_anual": "cargaHoraria",
        }
    ),
    "alunos": MapeamentoRecurso(
        campos={
            "matricula_sige": "matricula",
            "nome": "nome",
            "nome_social": "nomeSocial",
            "responsavel_nome": "responsavel.nome",
            "situacao": "situacao",
            "numero_chamada": "numeroChamada",
        }
    ),
    "diario": MapeamentoRecurso(
        lista="alunos",
        campos={
            "matricula_sige": "matricula",
            "nota": "nota",
            "nota_recuperacao": "notaRecuperacao",
            "faltas": "faltas",
            "situacao_sige": "situacao",
        },
        cabecalho={"aulas_dadas": "aulasDadas", "aulas_previstas": "aulasPrevistas"},
    ),
}


@dataclass(frozen=True)
class TabelaHtml:
    """Leitura de uma tabela HTML (usada apenas com MODO_EXTRACAO = "html").

    url:       rota da página (mesmos placeholders de RotasApi).
    linhas:    seletor CSS das linhas de dados (ex.: "table#alunos tbody tr").
    colunas:   campo interno → "seletor relativo à linha[@atributo]".
               "td:nth-child(2)" pega o texto; "td:nth-child(1) a@href" pega o atributo.
    extrair:   campo interno → regex com UM grupo aplicada ao valor lido (ex.: id no href).
    cabecalho: campo interno → seletor CSS de um elemento único da página.
    """

    url: str
    linhas: str
    colunas: dict[str, str]
    extrair: dict[str, str] = field(default_factory=dict)
    cabecalho: dict[str, str] = field(default_factory=dict)


TABELAS_HTML: dict[str, TabelaHtml] = {
    "periodos": TabelaHtml(
        url="/periodos?ano={ano_letivo}",
        linhas="table.periodos tbody tr",
        colunas={"codigo_sige": "@data-id", "ordem": "td:nth-child(1)", "nome": "td:nth-child(2)"},
    ),
    "turmas": TabelaHtml(
        url="/turmas?ano={ano_letivo}",
        linhas="table.turmas tbody tr",
        colunas={
            "codigo_sige": "td:nth-child(1) a@href",
            "nome": "td:nth-child(1)",
            "serie": "td:nth-child(2)",
            "turno": "td:nth-child(3)",
            "curso_nome": "td:nth-child(4)",
        },
        extrair={"codigo_sige": r"turmas?/(\w+)"},
    ),
    "disciplinas": TabelaHtml(
        url="/turmas/{turma_id}/disciplinas",
        linhas="table.disciplinas tbody tr",
        colunas={
            "codigo_sige": "@data-id",
            "nome": "td:nth-child(1)",
            "professor_nome": "td:nth-child(2)",
            "carga_horaria_anual": "td:nth-child(3)",
        },
    ),
    "alunos": TabelaHtml(
        url="/turmas/{turma_id}/alunos",
        linhas="table.alunos tbody tr",
        colunas={
            "numero_chamada": "td:nth-child(1)",
            "matricula_sige": "td:nth-child(2)",
            "nome": "td:nth-child(3)",
            "situacao": "td:nth-child(4)",
        },
    ),
    "diario": TabelaHtml(
        url="/turmas/{turma_id}/disciplinas/{disciplina_id}/diario?periodo={periodo_id}",
        linhas="table.diario tbody tr",
        colunas={
            "matricula_sige": "td:nth-child(1)",
            "nota": "td:nth-child(3)",
            "nota_recuperacao": "td:nth-child(4)",
            "faltas": "td:nth-child(5)",
        },
        cabecalho={"aulas_dadas": "#aulas-dadas", "aulas_previstas": "#aulas-previstas"},
    ),
}

# Situações de matrícula do portal → vocabulário interno (chaves sem acento, minúsculas).
MAPA_SITUACOES: dict[str, str] = {
    "ativo": "ativa",
    "ativa": "ativa",
    "matriculado": "ativa",
    "matriculada": "ativa",
    "cursando": "ativa",
    "transferido": "transferida",
    "transferida": "transferida",
    "remanejado": "remanejada",
    "remanejada": "remanejada",
    "abandono": "abandono",
    "desistente": "abandono",
    "evadido": "abandono",
    "cancelado": "cancelada",
    "cancelada": "cancelada",
}


@dataclass(frozen=True)
class SeletoresSige:
    login: SeletoresLogin = field(default_factory=SeletoresLogin)
    rotas_api: RotasApi = field(default_factory=RotasApi)
    campos_api: dict[str, MapeamentoRecurso] = field(default_factory=lambda: dict(CAMPOS_API))
    tabelas_html: dict[str, TabelaHtml] = field(default_factory=lambda: dict(TABELAS_HTML))
    modo_extracao: ModoExtracao = "api"
    cabecalhos_http: dict[str, str] = field(
        default_factory=lambda: {
            "Accept": "application/json, text/plain, */*",
            "X-Requested-With": "XMLHttpRequest",
        }
    )
    # Se o portal exigir token CSRF lido de um cookie, informe o nome do cookie e do header.
    csrf_cookie: str | None = None
    csrf_header: str = "X-CSRF-TOKEN"

    def normalizar_situacao(self, valor: str | None) -> str | None:
        """Vocabulário interno ou None se a situação for desconhecida."""
        if valor is None:
            return "ativa"
        return MAPA_SITUACOES.get(sem_acentos(valor.strip()))


SELETORES = SeletoresSige()
