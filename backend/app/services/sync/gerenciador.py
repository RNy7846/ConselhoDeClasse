"""Orquestração das sincronizações: fila FIFO, bloqueio global, progresso e cancelamento.

- Executa uma sincronização por vez (asyncio.Lock, que é FIFO) e, como rede de segurança,
  o índice único parcial do banco impede dois jobs `executando` simultâneos.
- Até SYNC_MAX_FILA jobs aguardam na fila; cada usuário tem no máximo um job ativo.
- As credenciais do SIGE existem apenas no objeto `CredenciaisSige` da tarefa e são
  descartadas logo após o login (ou ao cancelar/falhar antes dele). Nada é gravado.
- Os dados são coletados em memória e gravados numa única transação curta ao final:
  cancelamento ou falha no meio do caminho não deixam dados parciais.
- Implantação: use UM processo (uvicorn sem --workers). Ao iniciar, jobs que estavam
  em andamento são marcados como falhos, pois suas credenciais se perderam no reinício.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy import CursorResult, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import ErroApi
from app.db.types import utcnow
from app.models.enums import AcaoAuditoria, ModoColetor, StatusSync, TipoSync
from app.models.sync import SyncJob
from app.models.user import User
from app.services.audit import registrar_auditoria
from app.services.configuracao import obter_parametros, url_sige_configurada
from app.services.sync.eventos import CanalEventos
from app.services.sync.persistencia import persistir_coleta
from scraper import criar_coletor
from scraper.base import AoProgredir, BaseSigeCollector, ConfigColetor
from scraper.errors import ColetaCanceladaError, ErroColetor
from scraper.models import CredenciaisSige, FiltroColeta, PacoteTurma, TurmaColetada

logger = logging.getLogger(__name__)

FabricaColetor = Callable[[str, ConfigColetor], BaseSigeCollector]

RETENCAO_EXECUCAO_S = 600.0  # eventos ficam disponíveis para (re)conexões por 10 min
INTERVALO_PERSISTIR_PROGRESSO_S = 2.0


@dataclass(eq=False)
class Execucao:
    job_id: uuid.UUID
    usuario_id: int | None
    usuario_email: str | None
    canal: CanalEventos = field(default_factory=CanalEventos)
    cancelar: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task[None] | None = None
    status: StatusSync = StatusSync.NA_FILA
    progresso: float = 0.0
    etapa: str | None = None
    ultimo_persistido: float = 0.0

    def verificar_cancelamento(self) -> None:
        if self.cancelar.is_set():
            raise ColetaCanceladaError


class GerenciadorSync:
    def __init__(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        settings: Settings,
        *,
        fabrica_coletor: FabricaColetor = criar_coletor,
        retencao_s: float = RETENCAO_EXECUCAO_S,
    ) -> None:
        self._sm = sessionmaker
        self._settings = settings
        self._fabrica = fabrica_coletor
        self._retencao = retencao_s
        self._lock = asyncio.Lock()  # uma sincronização por vez (FIFO)
        self._admissao = asyncio.Lock()  # torna atômicas as verificações de fila
        self._fila: list[uuid.UUID] = []
        self._execucoes: dict[uuid.UUID, Execucao] = {}
        self._remocoes: dict[uuid.UUID, asyncio.TimerHandle] = {}

    # ---------------------------------------------------------------- consulta
    @property
    def modo_coletor(self) -> ModoColetor:
        return ModoColetor(self._settings.sige_collector_mode)

    def execucao(self, job_id: uuid.UUID) -> Execucao | None:
        return self._execucoes.get(job_id)

    def canal(self, job_id: uuid.UUID) -> CanalEventos | None:
        ex = self._execucoes.get(job_id)
        return ex.canal if ex else None

    def posicao_na_fila(self, job_id: uuid.UUID) -> int | None:
        return self._fila.index(job_id) + 1 if job_id in self._fila else None

    # -------------------------------------------------------------- ciclo de vida
    async def recuperar_orfaos(self) -> int:
        async with self._sm() as s:
            resultado = await s.execute(
                update(SyncJob)
                .where(SyncJob.status.in_([StatusSync.NA_FILA, StatusSync.EXECUTANDO]))
                .values(
                    status=StatusSync.FALHOU,
                    mensagem_erro=(
                        "Interrompida: o servidor foi reiniciado durante a sincronização."
                    ),
                    finalizado_em=utcnow(),
                )
            )
            await s.commit()
            return cast(CursorResult[Any], resultado).rowcount

    async def encerrar(self) -> None:
        tarefas = [ex.task for ex in self._execucoes.values() if ex.task and not ex.task.done()]
        for tarefa in tarefas:
            tarefa.cancel()
        if tarefas:
            await asyncio.gather(*tarefas, return_exceptions=True)
        for handle in self._remocoes.values():
            handle.cancel()
        self._remocoes.clear()

    async def aguardar(self, job_id: uuid.UUID) -> None:
        """Espera a tarefa terminar (use `asyncio.timeout` em volta para limitar)."""
        ex = self._execucoes.get(job_id)
        if ex is None or ex.task is None:
            return
        with contextlib.suppress(asyncio.CancelledError):
            await asyncio.shield(ex.task)

    # ------------------------------------------------------------------ comandos
    async def iniciar(
        self,
        *,
        usuario: User,
        tipo: TipoSync,
        filtro: FiltroColeta,
        credenciais: CredenciaisSige,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> uuid.UUID:
        try:
            async with self._admissao:
                job_id = await self._admitir(usuario, tipo, filtro, ip, user_agent)
        except BaseException:
            credenciais.descartar()
            raise

        ex = Execucao(job_id=job_id, usuario_id=usuario.id, usuario_email=usuario.email)
        self._execucoes[job_id] = ex
        self._fila.append(job_id)
        self._publicar(ex, "status", "Sincronização registrada.")
        ex.task = asyncio.create_task(
            self._executar(ex, credenciais, filtro, tipo), name=f"sync-{job_id}"
        )
        return job_id

    async def _admitir(
        self,
        usuario: User,
        tipo: TipoSync,
        filtro: FiltroColeta,
        ip: str | None,
        user_agent: str | None,
    ) -> uuid.UUID:
        for ex in self._execucoes.values():
            if ex.usuario_id == usuario.id and not ex.status.finalizado:
                raise ErroApi(
                    409,
                    "Você já tem uma sincronização em andamento.",
                    "sync_em_andamento",
                    extras={"job_id": str(ex.job_id)},
                )
        # Sem execução em andamento, o primeiro da fila começa logo: cabe um a mais.
        capacidade = self._settings.sync_max_fila + (0 if self._lock.locked() else 1)
        if len(self._fila) >= capacidade:
            raise ErroApi(
                409,
                "A fila de sincronização está cheia. Aguarde as coletas em andamento.",
                "fila_cheia",
            )
        modo = self.modo_coletor
        async with self._sm() as s:
            job = SyncJob(
                tipo=tipo,
                status=StatusSync.NA_FILA,
                modo_coletor=modo,
                filtros=filtro.como_dict(),
                solicitado_por_id=usuario.id,
            )
            s.add(job)
            await s.flush()
            registrar_auditoria(
                s,
                acao=AcaoAuditoria.SYNC_DISPARADA,
                usuario=usuario,
                recurso_tipo="sync_job",
                recurso_id=str(job.id),
                ip=ip,
                user_agent=user_agent,
                detalhes={"tipo": tipo.value, "modo": modo.value, "filtros": filtro.como_dict()},
            )
            await s.commit()
            return job.id

    async def cancelar(
        self,
        job_id: uuid.UUID,
        *,
        usuario: User,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        async with self._sm() as s:
            job = await s.get(SyncJob, job_id)
            if job is None:
                raise ErroApi(404, "Sincronização não encontrada.", "nao_encontrado")
            if job.status.finalizado:
                raise ErroApi(409, "Esta sincronização já foi finalizada.", "sync_finalizada")
            ex = self._execucoes.get(job_id)
            if ex is None or ex.task is None or ex.task.done():
                raise ErroApi(
                    409,
                    "Esta sincronização não está em execução neste servidor.",
                    "sync_indisponivel",
                )
            job.cancelamento_solicitado = True
            registrar_auditoria(
                s,
                acao=AcaoAuditoria.SYNC_CANCELADA,
                usuario=usuario,
                recurso_tipo="sync_job",
                recurso_id=str(job_id),
                ip=ip,
                user_agent=user_agent,
            )
            await s.commit()
        ex.cancelar.set()
        self._publicar(ex, "log", f"Cancelamento solicitado por {usuario.nome}.", nivel="aviso")
        if job_id in self._fila:
            # Ainda na fila: interrompe já, para as credenciais não esperarem em memória.
            ex.task.cancel()

    # ------------------------------------------------------------------ execução
    def _publicar(
        self, ex: Execucao, tipo: str, mensagem: str, *, nivel: str = "info", **extras: Any
    ) -> None:
        ex.canal.publicar(
            {
                "tipo": tipo,
                "job_id": str(ex.job_id),
                "status": ex.status.value,
                "progresso": round(ex.progresso, 1),
                "mensagem": mensagem,
                "nivel": nivel,
                **extras,
            }
        )

    def _sair_da_fila(self, job_id: uuid.UUID) -> None:
        with contextlib.suppress(ValueError):
            self._fila.remove(job_id)

    def _agendar_remocao(self, job_id: uuid.UUID) -> None:
        def remover() -> None:
            self._execucoes.pop(job_id, None)
            self._remocoes.pop(job_id, None)

        self._remocoes[job_id] = asyncio.get_running_loop().call_later(self._retencao, remover)

    async def _executar(
        self, ex: Execucao, credenciais: CredenciaisSige, filtro: FiltroColeta, tipo: TipoSync
    ) -> None:
        inicio = time.monotonic()
        try:
            if self._lock.locked():
                self._publicar(
                    ex,
                    "status",
                    f"Na fila (posição {self.posicao_na_fila(ex.job_id)}): aguardando a "
                    "sincronização em andamento terminar.",
                )
            async with self._lock:
                self._sair_da_fila(ex.job_id)
                ex.verificar_cancelamento()
                await self._marcar_executando(ex)
                estatisticas = await self._coletar_e_gravar(ex, credenciais, filtro, tipo, inicio)
            ex.status = StatusSync.CONCLUIDA
            self._publicar(
                ex, "fim", "Sincronização concluída com sucesso.", estatisticas=estatisticas
            )
        except ColetaCanceladaError:
            await self._finalizar(
                ex,
                StatusSync.CANCELADA,
                "Sincronização cancelada. Nenhum dado desta coleta foi gravado.",
            )
        except ErroColetor as exc:
            await self._finalizar(ex, StatusSync.FALHOU, exc.mensagem)
        except asyncio.CancelledError:
            if ex.cancelar.is_set():
                status, mensagem = StatusSync.CANCELADA, "Sincronização cancelada antes de iniciar."
            else:
                status, mensagem = (
                    StatusSync.FALHOU,
                    "Sincronização interrompida: o servidor foi encerrado.",
                )
            await asyncio.shield(self._finalizar(ex, status, mensagem))
            raise
        except Exception as exc:
            logger.error(
                "Falha inesperada na sincronização %s (%s)",
                ex.job_id, type(exc).__name__, exc_info=exc,
            )  # fmt: skip
            await self._finalizar(
                ex,
                StatusSync.FALHOU,
                "Erro inesperado durante a sincronização. Consulte os logs do servidor.",
            )
        finally:
            credenciais.descartar()
            self._sair_da_fila(ex.job_id)
            ex.canal.encerrar()
            self._agendar_remocao(ex.job_id)

    async def _marcar_executando(self, ex: Execucao) -> None:
        async with self._sm() as s:
            job = await s.get(SyncJob, ex.job_id)
            if job is None:
                raise ErroColetor("O registro desta sincronização não foi encontrado.")
            job.status = StatusSync.EXECUTANDO
            job.iniciado_em = utcnow()
            job.etapa_atual = "Iniciando…"
            try:
                await s.commit()
            except IntegrityError:
                await s.rollback()
                raise ErroColetor(
                    "Outra sincronização já está em execução (possivelmente em outro processo "
                    "do servidor). Tente novamente em instantes."
                ) from None
        ex.status = StatusSync.EXECUTANDO
        self._publicar(ex, "status", "Sincronização iniciada.")

    async def _config_coletor(self) -> ConfigColetor:
        async with self._sm() as s:
            params = await obter_parametros(s, self._settings)
        st = self._settings
        return ConfigColetor(
            base_url=params.sige_base_url or url_sige_configurada(st.sige_base_url) or "",
            intervalo_requisicoes_s=st.sige_request_delay_seconds,
            max_tentativas=st.sige_max_retries + 1,
            backoff_base_s=st.sige_backoff_base_seconds,
            timeout_s=st.sige_timeout_seconds,
            headless=st.sige_headless,
            numero_periodos=params.numero_periodos,
            mock_seed=st.mock_seed,
            mock_intervalo_s=st.mock_delay_seconds,
        )

    def _callback_progresso(
        self, ex: Execucao, turma: TurmaColetada, base: float, peso: float
    ) -> AoProgredir:
        async def ao_progredir(descricao: str, fracao: float) -> None:
            ex.verificar_cancelamento()
            await self._progresso(
                ex,
                base + peso * max(0.0, min(1.0, fracao)),
                f"{turma.nome} — {descricao}",
                turma=turma.nome,
                disciplina=descricao,
            )

        return ao_progredir

    async def _coletar_e_gravar(
        self,
        ex: Execucao,
        credenciais: CredenciaisSige,
        filtro: FiltroColeta,
        tipo: TipoSync,
        inicio: float,
    ) -> dict[str, Any]:
        ano = filtro.ano_letivo
        pacotes: list[PacoteTurma] = []
        async with self._fabrica(
            self._settings.sige_collector_mode, await self._config_coletor()
        ) as coletor:
            await self._progresso(ex, 1, "Autenticando no SIGE…", forcar=True)
            try:
                await coletor.autenticar(credenciais)
            finally:
                credenciais.descartar()
            self._publicar(
                ex, "log", "Login no SIGE realizado. As credenciais foram descartadas da memória."
            )
            ex.verificar_cancelamento()

            await self._progresso(ex, 3, "Lendo os períodos letivos…")
            periodos = await coletor.listar_periodos(ano)
            if not periodos:
                raise ErroColetor(f"O SIGE não retornou períodos letivos para {ano}.")
            periodos_alvo = list(periodos)
            if filtro.periodos:
                faltantes = sorted(set(filtro.periodos) - {p.ordem for p in periodos})
                if faltantes:
                    raise ErroColetor(
                        f"Período(s) {', '.join(map(str, faltantes))} não encontrado(s) no SIGE "
                        f"para {ano}."
                    )
                periodos_alvo = [p for p in periodos if p.ordem in filtro.periodos]

            await self._progresso(ex, 4, "Lendo as turmas…")
            turmas = await coletor.listar_turmas(ano)
            if filtro.turmas:
                codigos = set(filtro.turmas)
                ausentes = sorted(codigos - {t.codigo_sige for t in turmas})
                if ausentes:
                    self._publicar(
                        ex, "log", f"Turma(s) não encontrada(s) no SIGE: {', '.join(ausentes)}.",
                        nivel="aviso",
                    )  # fmt: skip
                turmas = [t for t in turmas if t.codigo_sige in codigos]
            if not turmas:
                raise ErroColetor("Nenhuma turma encontrada no SIGE para os filtros informados.")
            self._publicar(
                ex, "log", f"{len(turmas)} turma(s) e {len(periodos_alvo)} período(s) a coletar."
            )

            total = len(turmas)
            for i, turma in enumerate(turmas):
                ex.verificar_cancelamento()
                base, peso = 5 + 85 * i / total, 85 / total
                await self._progresso(
                    ex,
                    base,
                    f"Coletando {turma.nome} ({i + 1}/{total})",
                    turma=turma.nome,
                    forcar=True,
                )
                pacote = await coletor.coletar_turma(
                    turma, periodos_alvo, self._callback_progresso(ex, turma, base, peso)
                )
                pacotes.append(pacote)
                for aviso in pacote.avisos:
                    self._publicar(ex, "log", f"{turma.nome}: {aviso}", nivel="aviso")
                self._publicar(
                    ex,
                    "log",
                    f"{turma.nome}: {len(pacote.alunos)} alunos, "
                    f"{len(pacote.registros)} lançamentos coletados.",
                )

        ex.verificar_cancelamento()
        await self._progresso(ex, 92, "Gravando o snapshot no banco de dados…", forcar=True)
        async with self._sm() as s:
            estatisticas = await persistir_coleta(
                s,
                job_id=ex.job_id,
                ano_letivo=ano,
                tipo=tipo,
                periodos=periodos,
                periodos_coletados=periodos_alvo,
                pacotes=pacotes,
            )
            estatisticas["duracao_s"] = round(time.monotonic() - inicio, 1)
            job = await s.get(SyncJob, ex.job_id)
            if job is None:
                raise ErroColetor("O registro desta sincronização não foi encontrado.")
            job.status = StatusSync.CONCLUIDA
            job.progresso = 100.0
            job.etapa_atual = "Concluída"
            job.mensagem_erro = None
            job.finalizado_em = utcnow()
            job.estatisticas = estatisticas
            registrar_auditoria(
                s,
                acao=AcaoAuditoria.SYNC_FINALIZADA,
                usuario_id=ex.usuario_id,
                usuario_email=ex.usuario_email,
                recurso_tipo="sync_job",
                recurso_id=str(ex.job_id),
                detalhes={
                    "status": StatusSync.CONCLUIDA.value,
                    "turmas": estatisticas["turmas"],
                    "registros": estatisticas["registros"],
                },
            )
            await s.commit()
        ex.progresso = 100.0
        return estatisticas

    async def _progresso(
        self,
        ex: Execucao,
        valor: float,
        etapa: str,
        *,
        turma: str | None = None,
        disciplina: str | None = None,
        forcar: bool = False,
    ) -> None:
        ex.progresso = max(ex.progresso, min(99.0, valor))
        ex.etapa = etapa
        self._publicar(ex, "progresso", etapa, etapa=etapa, turma=turma, disciplina=disciplina)
        agora = time.monotonic()
        if not forcar and agora - ex.ultimo_persistido < INTERVALO_PERSISTIR_PROGRESSO_S:
            return
        ex.ultimo_persistido = agora
        try:
            async with self._sm() as s:
                await s.execute(
                    update(SyncJob)
                    .where(SyncJob.id == ex.job_id)
                    .values(progresso=round(ex.progresso, 1), etapa_atual=etapa[:200])
                )
                await s.commit()
        except SQLAlchemyError:
            logger.warning(
                "Não foi possível registrar o progresso do job %s", ex.job_id, exc_info=True
            )

    async def _finalizar(self, ex: Execucao, status: StatusSync, mensagem: str) -> None:
        ex.status = status
        try:
            async with self._sm() as s:
                await s.execute(
                    update(SyncJob)
                    .where(SyncJob.id == ex.job_id)
                    .values(
                        status=status,
                        mensagem_erro=mensagem,
                        etapa_atual=mensagem[:200],
                        finalizado_em=utcnow(),
                    )
                )
                registrar_auditoria(
                    s,
                    acao=AcaoAuditoria.SYNC_FINALIZADA,
                    usuario_id=ex.usuario_id,
                    usuario_email=ex.usuario_email,
                    recurso_tipo="sync_job",
                    recurso_id=str(ex.job_id),
                    detalhes={"status": status.value, "mensagem": mensagem},
                )
                await s.commit()
        except SQLAlchemyError:
            logger.error("Não foi possível registrar o fim do job %s", ex.job_id, exc_info=True)
        self._publicar(
            ex, "fim", mensagem, nivel="aviso" if status is StatusSync.CANCELADA else "erro"
        )
