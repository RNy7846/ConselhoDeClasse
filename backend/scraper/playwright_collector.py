"""Coletor real do SIGE: Playwright para o login + httpx (cookies da sessão) para os dados.

Fluxo:
1. Abre o Chromium, preenche usuário/senha com os seletores de `selectors.py` e aguarda um
   indicador de sucesso, erro ou CAPTCHA. As credenciais são descartadas assim que digitadas.
2. Modo "api" (padrão): copia os cookies para um `httpx.AsyncClient`, fecha o navegador e
   consome a API interna do portal. Modo "html": mantém a página aberta e lê tabelas.
3. Toda requisição passa pelo limitador (pausa mínima entre chamadas) e por retry com
   backoff exponencial para falhas transitórias (timeout, HTTP 429/5xx).
4. HTTP 401/403 ou redirecionamento para a página de login ⇒ `SessaoExpiradaError`.

Mensagens de erro nunca reaproveitam o texto de exceções do Playwright/httpx (que podem
conter detalhes da ação executada): são substituídas por mensagens próprias (`from None`).

Pré-requisito do modo real: `playwright install chromium` (uma única vez).
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Sequence
from typing import TYPE_CHECKING, Any, Literal, Protocol
from urllib.parse import quote, urljoin

import httpx

from scraper import parsing
from scraper.base import AoProgredir, BaseSigeCollector, ConfigColetor
from scraper.errors import (
    CaptchaDetectadoError,
    ErroAutenticacaoSige,
    ErroColetor,
    ErroComunicacaoSige,
    ErroConfiguracaoColetor,
    ErroTransitorio,
    SessaoExpiradaError,
)
from scraper.models import (
    AlunoColetado,
    CredenciaisSige,
    CursoColetado,
    DisciplinaColetada,
    PacoteTurma,
    PeriodoColetado,
    RegistroColetado,
    TurmaColetada,
)
from scraper.selectors import SELETORES, MapeamentoRecurso, SeletoresSige
from scraper.throttle import Dormir, LimitadorRequisicoes, com_retry

if TYPE_CHECKING:
    from playwright.async_api import Browser, Page, Playwright

logger = logging.getLogger(__name__)


class FonteDados(Protocol):
    """Origem de registros já normalizados (campos internos → valores brutos)."""

    async def obter(self, recurso: str, **params: str) -> list[dict[str, Any]]: ...

    async def fechar(self) -> None: ...


def _codificar(params: dict[str, str]) -> dict[str, str]:
    return {k: quote(str(v), safe="") for k, v in params.items()}


def _retentavel(exc: BaseException) -> bool:
    return isinstance(exc, ErroTransitorio)


def normalizar_resposta(
    dados: Any, mapeamento: MapeamentoRecurso, recurso: str
) -> list[dict[str, Any]]:
    itens = parsing.extrair_caminho(dados, mapeamento.lista)
    if not isinstance(itens, list):
        raise ErroColetor(
            f"A resposta de '{recurso}' veio em formato inesperado (lista não encontrada em "
            f"'{mapeamento.lista or 'raiz'}'). Revise scraper/selectors.py."
        )
    cabecalho = {c: parsing.extrair_caminho(dados, cam) for c, cam in mapeamento.cabecalho.items()}
    linhas: list[dict[str, Any]] = []
    for item in itens:
        if isinstance(item, dict):
            linha = {c: parsing.extrair_caminho(item, cam) for c, cam in mapeamento.campos.items()}
            linha.update(cabecalho)
            linhas.append(linha)
    return linhas


class FonteApiHttpx:
    """Consome a API JSON interna do portal reaproveitando os cookies da sessão."""

    def __init__(
        self,
        cliente: httpx.AsyncClient,
        seletores: SeletoresSige,
        limitador: LimitadorRequisicoes,
        *,
        tentativas: int,
        backoff_base_s: float,
        dormir: Dormir = asyncio.sleep,
    ) -> None:
        self._cliente = cliente
        self._seletores = seletores
        self._limitador = limitador
        self._tentativas = max(1, tentativas)
        self._backoff = backoff_base_s
        self._dormir = dormir

    @classmethod
    def criar(
        cls,
        base_url: str,
        cookies: httpx.Cookies,
        seletores: SeletoresSige,
        config: ConfigColetor,
        limitador: LimitadorRequisicoes,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        dormir: Dormir = asyncio.sleep,
    ) -> FonteApiHttpx:
        cabecalhos = dict(seletores.cabecalhos_http)
        if seletores.csrf_cookie and (token := cookies.get(seletores.csrf_cookie)):
            cabecalhos[seletores.csrf_header] = token
        cliente = httpx.AsyncClient(
            base_url=base_url,
            cookies=cookies,
            headers=cabecalhos,
            timeout=httpx.Timeout(config.timeout_s),
            follow_redirects=False,
            transport=transport,
        )
        return cls(
            cliente,
            seletores,
            limitador,
            tentativas=config.max_tentativas,
            backoff_base_s=config.backoff_base_s,
            dormir=dormir,
        )

    async def obter(self, recurso: str, **params: str) -> list[dict[str, Any]]:
        rota = getattr(self._seletores.rotas_api, recurso).format(**_codificar(params))

        async def operacao() -> Any:
            return await self._get_json(rota, recurso)

        async def registrar(tentativa: int, exc: BaseException, espera: float) -> None:
            logger.warning(
                "SIGE instável em '%s' (tentativa %d): %s — nova tentativa em %.1fs",
                recurso, tentativa, exc, espera,
            )  # fmt: skip

        try:
            dados = await com_retry(
                operacao,
                tentativas=self._tentativas,
                backoff_base_s=self._backoff,
                retentavel=_retentavel,
                dormir=self._dormir,
                ao_retentar=registrar,
            )
        except ErroTransitorio as exc:
            raise ErroComunicacaoSige(
                f"{exc} Desistimos após {self._tentativas} tentativas."
            ) from None
        return normalizar_resposta(dados, self._seletores.campos_api[recurso], recurso)

    async def _get_json(self, rota: str, recurso: str) -> Any:
        await self._limitador.aguardar()
        try:
            resposta = await self._cliente.get(rota)
        except httpx.TimeoutException:
            raise ErroTransitorio(f"Tempo esgotado ao consultar '{recurso}' no SIGE.") from None
        except httpx.TransportError:
            raise ErroTransitorio(f"Falha de rede ao consultar '{recurso}' no SIGE.") from None

        fragmento_login = self._seletores.login.fragmento_url_login
        codigo = resposta.status_code
        if codigo in (401, 403) or (
            resposta.is_redirect and fragmento_login in resposta.headers.get("location", "")
        ):
            raise SessaoExpiradaError
        if codigo == 429 or codigo >= 500:
            raise ErroTransitorio(f"O SIGE respondeu HTTP {codigo} em '{recurso}'.")
        if codigo >= 300:
            raise ErroColetor(
                f"O SIGE respondeu HTTP {codigo} em '{recurso}'. "
                "Verifique a rota em scraper/selectors.py."
            )
        tipo = resposta.headers.get("content-type", "")
        if "json" not in tipo:
            inicio = resposta.text[:5000].lower()
            if 'type="password"' in inicio or "type='password'" in inicio:
                raise SessaoExpiradaError
            raise ErroColetor(
                f"A resposta de '{recurso}' não é JSON ({tipo or 'sem content-type'}). "
                "Se o portal usa páginas HTML, ajuste MODO_EXTRACAO em scraper/selectors.py."
            )
        try:
            return resposta.json()
        except ValueError:
            raise ErroColetor(f"O SIGE devolveu um JSON inválido em '{recurso}'.") from None

    async def fechar(self) -> None:
        await self._cliente.aclose()


_JS_EXTRAIR_LINHAS = """(linhas, colunas) => linhas.map((tr) => {
  const r = {};
  for (const [campo, spec] of Object.entries(colunas)) {
    const i = spec.lastIndexOf('@');
    const sel = (i >= 0 ? spec.slice(0, i) : spec).trim();
    const attr = i >= 0 ? spec.slice(i + 1).trim() : null;
    const el = sel ? tr.querySelector(sel) : tr;
    r[campo] = el ? (attr ? el.getAttribute(attr) : (el.textContent || '').trim()) : null;
  }
  return r;
})"""


def _eh_timeout_playwright(exc: BaseException) -> bool:
    tipo = type(exc)
    return tipo.__name__ == "TimeoutError" and tipo.__module__.startswith("playwright")


class FontePaginaHtml:
    """Lê tabelas HTML com a página autenticada do Playwright (portais sem API JSON)."""

    def __init__(
        self,
        pagina: Page,
        base_url: str,
        seletores: SeletoresSige,
        limitador: LimitadorRequisicoes,
        *,
        tentativas: int,
        backoff_base_s: float,
    ) -> None:
        self._pagina = pagina
        self._base = base_url
        self._seletores = seletores
        self._limitador = limitador
        self._tentativas = max(1, tentativas)
        self._backoff = backoff_base_s

    async def obter(self, recurso: str, **params: str) -> list[dict[str, Any]]:
        tabela = self._seletores.tabelas_html[recurso]
        url = urljoin(self._base, tabela.url.format(**_codificar(params)).lstrip("/"))

        async def carregar() -> list[dict[str, Any]]:
            await self._limitador.aguardar()
            try:
                await self._pagina.goto(url, wait_until="domcontentloaded")
            except Exception as exc:
                if _eh_timeout_playwright(exc):
                    raise ErroTransitorio(f"Tempo esgotado ao abrir '{recurso}'.") from None
                raise ErroComunicacaoSige(f"Falha ao abrir a página de '{recurso}'.") from None
            if self._seletores.login.fragmento_url_login in self._pagina.url:
                raise SessaoExpiradaError
            linhas: list[dict[str, Any]] = await self._pagina.eval_on_selector_all(
                tabela.linhas, _JS_EXTRAIR_LINHAS, tabela.colunas
            )
            cabecalho: dict[str, Any] = {}
            for campo, seletor in tabela.cabecalho.items():
                local = self._pagina.locator(seletor)
                cabecalho[campo] = await local.first.text_content() if await local.count() else None
            return [linha | cabecalho for linha in linhas]

        try:
            linhas = await com_retry(
                carregar,
                tentativas=self._tentativas,
                backoff_base_s=self._backoff,
                retentavel=_retentavel,
            )
        except ErroTransitorio as exc:
            raise ErroComunicacaoSige(
                f"{exc} Desistimos após {self._tentativas} tentativas."
            ) from None
        for campo, padrao in tabela.extrair.items():
            regex = re.compile(padrao)
            for linha in linhas:
                if isinstance(linha.get(campo), str) and (m := regex.search(linha[campo])):
                    linha[campo] = m.group(1)
        return linhas

    async def fechar(self) -> None:
        return None  # a página pertence ao navegador, fechado pelo coletor


class PlaywrightSigeCollector(BaseSigeCollector):
    modo = "playwright"

    def __init__(
        self,
        config: ConfigColetor,
        *,
        seletores: SeletoresSige = SELETORES,
        transport: httpx.AsyncBaseTransport | None = None,
        fonte: FonteDados | None = None,
    ) -> None:
        self._config = config
        self._seletores = seletores
        self._transport = transport
        self._limitador = LimitadorRequisicoes(config.intervalo_requisicoes_s)
        self._fonte: FonteDados | None = fonte  # injetável em testes
        self._pw: Playwright | None = None
        self._navegador: Browser | None = None

    # ------------------------------------------------------------ autenticação
    def _base_url(self) -> str:
        base = self._config.base_url.strip()
        if not base.startswith(("http://", "https://")):
            raise ErroConfiguracaoColetor(
                "Defina a URL do SIGE (SIGE_BASE_URL no .env ou no painel Admin) "
                "antes de usar o modo playwright."
            )
        return base.rstrip("/") + "/"

    async def autenticar(self, credenciais: CredenciaisSige) -> None:
        try:
            base = self._base_url()
            try:
                from playwright.async_api import Error as ErroPlaywright
                from playwright.async_api import TimeoutError as TempoEsgotadoPlaywright
                from playwright.async_api import async_playwright
            except ImportError:
                raise ErroConfiguracaoColetor(
                    "Pacote playwright não instalado (pip install playwright)."
                ) from None

            login = self._seletores.login
            try:
                self._pw = await async_playwright().start()
                try:
                    self._navegador = await self._pw.chromium.launch(headless=self._config.headless)
                except ErroPlaywright:
                    raise ErroConfiguracaoColetor(
                        "Navegador Chromium não encontrado. Execute uma vez: "
                        "playwright install chromium"
                    ) from None
                contexto = await self._navegador.new_context(locale="pt-BR")
                pagina = await contexto.new_page()
                pagina.set_default_timeout(self._config.timeout_s * 1000)

                await self._limitador.aguardar()
                await pagina.goto(
                    urljoin(base, login.url_login.lstrip("/")), wait_until="domcontentloaded"
                )
                if await pagina.locator(login.indicador_captcha).count():
                    raise CaptchaDetectadoError
                await pagina.locator(login.campo_usuario).first.fill(credenciais.usuario)
                await pagina.locator(login.campo_senha).first.fill(credenciais.senha)
                credenciais.descartar()  # não precisamos mais delas
                await pagina.locator(login.botao_entrar).first.click()

                resultado = await self._resultado_login(pagina)
                if resultado == "captcha":
                    raise CaptchaDetectadoError
                if resultado == "erro":
                    raise ErroAutenticacaoSige

                if self._seletores.modo_extracao == "html":
                    self._fonte = FontePaginaHtml(
                        pagina,
                        base,
                        self._seletores,
                        self._limitador,
                        tentativas=self._config.max_tentativas,
                        backoff_base_s=self._config.backoff_base_s,
                    )
                else:
                    cookies = httpx.Cookies()
                    for c in await contexto.cookies():
                        cookies.set(
                            c["name"],
                            c["value"],
                            domain=c.get("domain", ""),
                            path=c.get("path", "/"),
                        )
                    await self._fechar_navegador()
                    self._fonte = FonteApiHttpx.criar(
                        base, cookies, self._seletores, self._config, self._limitador,
                        transport=self._transport,
                    )  # fmt: skip
            except TempoEsgotadoPlaywright:
                raise ErroComunicacaoSige(
                    "O SIGE não respondeu ao login dentro do tempo limite."
                ) from None
            except ErroPlaywright as exc:
                raise ErroComunicacaoSige(
                    f"Falha no navegador automatizado durante o login ({type(exc).__name__})."
                ) from None
        except BaseException:
            await self._fechar_navegador()
            raise
        finally:
            credenciais.descartar()

    async def _resultado_login(self, pagina: Page) -> Literal["ok", "erro", "captcha"]:
        login = self._seletores.login
        qualquer = pagina.locator(
            f"{login.indicador_sucesso}, {login.indicador_erro}, {login.indicador_captcha}"
        )
        await qualquer.first.wait_for(state="attached")
        if await pagina.locator(login.indicador_captcha).count():
            return "captcha"
        if await pagina.locator(login.indicador_sucesso).count():
            return "ok"
        return "erro"

    # ------------------------------------------------------------------ dados
    async def _obter(self, recurso: str, **params: str) -> list[dict[str, Any]]:
        if self._fonte is None:
            raise SessaoExpiradaError
        return await self._fonte.obter(recurso, **params)

    async def listar_periodos(self, ano_letivo: int) -> list[PeriodoColetado]:
        periodos = []
        for d in await self._obter("periodos", ano_letivo=str(ano_letivo)):
            ordem = parsing.inteiro(d.get("ordem"))
            if ordem is None or not 1 <= ordem <= 6:
                raise ErroColetor(
                    "Não foi possível identificar a ordem de um período letivo "
                    "(campo 'ordem'). Revise scraper/selectors.py."
                )
            periodos.append(
                PeriodoColetado(
                    codigo_sige=parsing.obrigatorio(
                        d.get("codigo_sige"), "codigo_sige", "periodos"
                    ),
                    ordem=ordem,
                    nome=parsing.texto(d.get("nome")) or f"{ordem}º período",
                    ano_letivo=ano_letivo,
                    data_inicio=parsing.data(d.get("data_inicio")),
                    data_fim=parsing.data(d.get("data_fim")),
                    encerrado=bool(parsing.booleano(d.get("encerrado"))),
                )
            )
        return sorted(periodos, key=lambda p: p.ordem)

    async def listar_turmas(self, ano_letivo: int) -> list[TurmaColetada]:
        turmas = []
        for d in await self._obter("turmas", ano_letivo=str(ano_letivo)):
            curso_nome = parsing.texto(d.get("curso_nome"))
            turmas.append(
                TurmaColetada(
                    codigo_sige=parsing.obrigatorio(d.get("codigo_sige"), "codigo_sige", "turmas"),
                    nome=parsing.obrigatorio(d.get("nome"), "nome", "turmas"),
                    ano_letivo=ano_letivo,
                    serie=parsing.texto(d.get("serie")),
                    turno=parsing.texto(d.get("turno")),
                    curso=CursoColetado(parsing.texto(d.get("curso_codigo")), curso_nome)
                    if curso_nome
                    else None,
                )
            )
        return turmas

    async def coletar_turma(
        self,
        turma: TurmaColetada,
        periodos: Sequence[PeriodoColetado],
        ao_progredir: AoProgredir,
    ) -> PacoteTurma:
        tid = turma.codigo_sige
        avisos: list[str] = []

        disciplinas = [
            DisciplinaColetada(
                codigo_sige=parsing.obrigatorio(d.get("codigo_sige"), "codigo_sige", "disciplinas"),
                nome=parsing.obrigatorio(d.get("nome"), "nome", "disciplinas"),
                area_conhecimento=parsing.texto(d.get("area_conhecimento")),
                professor_nome=parsing.texto(d.get("professor_nome")),
                carga_horaria_anual=self._positivo(parsing.inteiro(d.get("carga_horaria_anual"))),
            )
            for d in await self._obter("disciplinas", turma_id=tid)
        ]

        alunos: list[AlunoColetado] = []
        for d in await self._obter("alunos", turma_id=tid):
            bruto = parsing.texto(d.get("situacao"))
            situacao = self._seletores.normalizar_situacao(bruto)
            if situacao is None:
                avisos.append(f"Situação de matrícula desconhecida '{bruto}' tratada como ativa.")
                situacao = "ativa"
            alunos.append(
                AlunoColetado(
                    matricula_sige=parsing.obrigatorio(
                        d.get("matricula_sige"), "matricula_sige", "alunos"
                    ),
                    nome=parsing.obrigatorio(d.get("nome"), "nome", "alunos"),
                    nome_social=parsing.texto(d.get("nome_social")),
                    responsavel_nome=parsing.texto(d.get("responsavel_nome")),
                    situacao=situacao,
                    numero_chamada=parsing.inteiro(d.get("numero_chamada")),
                )
            )
        matriculas = {a.matricula_sige for a in alunos}

        registros: list[RegistroColetado] = []
        notas_invalidas = desconhecidos = 0
        for i, disc in enumerate(disciplinas):
            for periodo in periodos:
                linhas = await self._obter(
                    "diario",
                    turma_id=tid,
                    disciplina_id=disc.codigo_sige,
                    periodo_id=periodo.codigo_sige,
                )
                for d in linhas:
                    matricula = parsing.texto(d.get("matricula_sige"))
                    if matricula is None or matricula not in matriculas:
                        desconhecidos += 1
                        continue
                    nota, inv1 = self._nota(d.get("nota"))
                    recuperacao, inv2 = self._nota(d.get("nota_recuperacao"))
                    notas_invalidas += inv1 + inv2
                    registros.append(
                        RegistroColetado(
                            matricula_sige=matricula,
                            disciplina_codigo=disc.codigo_sige,
                            periodo_ordem=periodo.ordem,
                            nota=nota,
                            nota_recuperacao=recuperacao,
                            faltas=max(0, parsing.inteiro(d.get("faltas")) or 0),
                            aulas_dadas=self._nao_negativo(parsing.inteiro(d.get("aulas_dadas"))),
                            aulas_previstas=self._nao_negativo(
                                parsing.inteiro(d.get("aulas_previstas"))
                            ),
                            situacao_sige=parsing.texto(d.get("situacao_sige")),
                        )
                    )
            await ao_progredir(disc.nome, (i + 1) / len(disciplinas))
        if not disciplinas:
            avisos.append(f"Nenhuma disciplina encontrada para {turma.nome}.")
            await ao_progredir("sem disciplinas", 1.0)
        if notas_invalidas:
            avisos.append(
                f"{notas_invalidas} nota(s) fora da escala 0–10 ignoradas em {turma.nome}."
            )
        if desconhecidos:
            avisos.append(
                f"{desconhecidos} lançamento(s) de alunos fora da lista da turma "
                f"{turma.nome} ignorados."
            )
        return PacoteTurma(
            turma=turma, disciplinas=disciplinas, alunos=alunos, registros=registros, avisos=avisos
        )

    @staticmethod
    def _nota(valor: Any) -> tuple[float | None, int]:
        nota = parsing.numero_br(valor)
        if nota is not None and not 0 <= nota <= 10:
            return None, 1
        return nota, 0

    @staticmethod
    def _nao_negativo(valor: int | None) -> int | None:
        return valor if valor is not None and valor >= 0 else None

    @staticmethod
    def _positivo(valor: int | None) -> int | None:
        return valor if valor is not None and valor > 0 else None

    # ------------------------------------------------------------- recursos
    async def _fechar_navegador(self) -> None:
        if self._navegador is not None:
            try:
                await self._navegador.close()
            except Exception:
                logger.debug("Falha ao fechar o navegador", exc_info=True)
            self._navegador = None
        if self._pw is not None:
            try:
                await self._pw.stop()
            except Exception:
                logger.debug("Falha ao encerrar o Playwright", exc_info=True)
            self._pw = None

    async def fechar(self) -> None:
        if self._fonte is not None:
            await self._fonte.fechar()
            self._fonte = None
        await self._fechar_navegador()
