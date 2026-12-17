"""Motor analítico do SIGE Conselho: funções puras (sem banco, sem HTTP).

Convenções
- Notas na escala 0–10; ``None`` = nota não lançada (nunca é tratada como zero).
- Nota efetiva de um período = maior valor entre a nota e a recuperação paralela.
- Média = média aritmética das notas efetivas lançadas (períodos com peso igual).
- Frequência = (aulas dadas − faltas) / aulas dadas. Sem aulas dadas ⇒ frequência ``None``
  (nunca divisão por zero).
- Limite anual de faltas = ⌊carga horária anual × (100 − frequência mínima) / 100⌋. Atingir o
  limite exato ainda é aprovação (75% exatos passam); ultrapassá-lo reprova por falta.
- Comparações com os limites usam tolerância numérica: média 6,0 exata ou frequência 75%
  exata contam como "no limite", não "abaixo".
- Não há arredondamento institucional da média (ex.: 5,95 → 6,0): os valores são exatos.

Semáforo (aluno × disciplina)
- Vermelho: média abaixo da mínima, frequência abaixo da mínima ou limite de faltas
  ultrapassado.
- Amarelo: média limítrofe (mínima ≤ média < mínima + margem) ou frequência abaixo do
  limiar de alerta. Faltas restantes e projetadas são informativas.
- Verde: nenhum dos anteriores. Sem dados: nem nota nem aula registrada.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal

EPS = 1e-9


class Semaforo(StrEnum):
    SEM_DADOS = "sem_dados"
    VERDE = "verde"
    AMARELO = "amarelo"
    VERMELHO = "vermelho"

    @property
    def gravidade(self) -> int:
        return _GRAVIDADE[self]


_GRAVIDADE = {
    Semaforo.SEM_DADOS: 0,
    Semaforo.VERDE: 1,
    Semaforo.AMARELO: 2,
    Semaforo.VERMELHO: 3,
}


class Quadrante(StrEnum):
    BOM_DESEMPENHO = "bom_desempenho"
    DIFICULDADE_APRENDIZAGEM = "dificuldade_aprendizagem"
    RISCO_INFREQUENCIA = "risco_infrequencia"
    ATENCAO_FREQUENCIA = "atencao_frequencia"

    @property
    def rotulo(self) -> str:
        return _ROTULOS_QUADRANTE[self]


_ROTULOS_QUADRANTE = {
    Quadrante.BOM_DESEMPENHO: "Bom desempenho",
    Quadrante.DIFICULDADE_APRENDIZAGEM: "Dificuldade de aprendizagem",
    Quadrante.RISCO_INFREQUENCIA: "Risco por infrequência",
    Quadrante.ATENCAO_FREQUENCIA: "Atenção à frequência",
}


class SituacaoSimulacao(StrEnum):
    APROVADO = "aprovado"
    POSSIVEL = "possivel"
    DEPENDE_DA_FINAL = "depende_da_final"
    REPROVADO = "reprovado"


@dataclass(frozen=True)
class Parametros:
    media_minima: float = 6.0
    frequencia_minima: float = 75.0
    frequencia_alerta: float = 80.0
    queda_brusca_limiar: float = 2.0
    salto_faltas_pp: float = 15.0
    media_minima_final: float = 5.0
    peso_media_anual: float = 0.6
    numero_periodos: int = 4
    margem_limitrofe: float = 0.5
    nota_maxima: float = 10.0

    def __post_init__(self) -> None:
        if not 0 < self.media_minima <= self.nota_maxima:
            raise ValueError("media_minima fora da escala")
        if not 0 < self.frequencia_minima <= self.frequencia_alerta <= 100:
            raise ValueError("exige 0 < frequencia_minima <= frequencia_alerta <= 100")
        if not 0 < self.peso_media_anual < 1:
            raise ValueError("peso_media_anual deve estar entre 0 e 1")
        if self.numero_periodos < 1:
            raise ValueError("numero_periodos deve ser >= 1")


# --------------------------------------------------------------------------- básicos
def _ge(a: float, b: float) -> bool:
    return a >= b - EPS


def _lt(a: float, b: float) -> bool:
    return a < b - EPS


def _teto(valor: float, casas: int = 1) -> float:
    """Arredonda para cima na casa decimal (nota necessária nunca fica subestimada)."""
    fator = 10.0**casas
    return math.ceil(valor * fator - EPS) / fator


def media_abaixo(valor: float | None, params: Parametros) -> bool:
    """Média lançada e abaixo da mínima (a mínima exata não conta como abaixo)."""
    return valor is not None and _lt(valor, params.media_minima)


def nota_efetiva(nota: float | None, recuperacao: float | None) -> float | None:
    valores = [v for v in (nota, recuperacao) if v is not None]
    return max(valores) if valores else None


def media(valores: Iterable[float | None]) -> float | None:
    validos = [v for v in valores if v is not None]
    return sum(validos) / len(validos) if validos else None


def frequencia(faltas: int, aulas_dadas: int | None) -> float | None:
    """Percentual de presença; ``None`` quando não houve aula registrada."""
    if not aulas_dadas or aulas_dadas <= 0:
        return None
    faltas = min(max(faltas, 0), aulas_dadas)
    return (aulas_dadas - faltas) * 100 / aulas_dadas


def percentual_faltas(faltas: int, aulas_dadas: int | None) -> float | None:
    freq = frequencia(faltas, aulas_dadas)
    return None if freq is None else 100 - freq


def limite_faltas(carga_horaria_anual: int | None, frequencia_minima: float) -> int | None:
    """Máximo de faltas no ano que ainda respeita a frequência mínima."""
    if not carga_horaria_anual or carga_horaria_anual <= 0:
        return None
    return math.floor(carga_horaria_anual * (100 - frequencia_minima) / 100 + EPS)


@dataclass(frozen=True)
class Lancamento:
    """Nota e faltas de um aluno numa disciplina, num período (identificado pela ordem)."""

    periodo: int
    nota: float | None = None
    nota_recuperacao: float | None = None
    faltas: int = 0
    aulas_dadas: int | None = None
    aulas_previstas: int | None = None

    @property
    def nota_efetiva(self) -> float | None:
        return nota_efetiva(self.nota, self.nota_recuperacao)

    @property
    def frequencia(self) -> float | None:
        return frequencia(self.faltas, self.aulas_dadas)


def carga_estimada(
    lancamentos: Sequence[Lancamento], carga_horaria_anual: int | None, numero_periodos: int
) -> int | None:
    """Carga anual informada ou, na falta dela, aulas previstas médias × nº de períodos."""
    if carga_horaria_anual and carga_horaria_anual > 0:
        return carga_horaria_anual
    previstas = media(float(lc.aulas_previstas) for lc in lancamentos if lc.aulas_previstas)
    return round(previstas * numero_periodos) if previstas else None


# ------------------------------------------------------------- resumo e semáforo
@dataclass(frozen=True)
class ResumoDisciplina:
    media: float | None
    notas_lancadas: int
    faltas: int
    aulas_dadas: int
    frequencia: float | None
    limite_faltas: int | None
    faltas_restantes: int | None  # negativo = limite ultrapassado
    faltas_projetadas: int | None  # no ritmo atual, até o fim do ano
    semaforo: Semaforo
    motivos: tuple[str, ...] = ()


def _fmt(valor: float) -> str:
    return f"{valor:.1f}".replace(".", ",")


def resumir_disciplina(
    lancamentos: Sequence[Lancamento],
    params: Parametros,
    carga_horaria_anual: int | None = None,
    *,
    considerar_limite_anual: bool = True,
) -> ResumoDisciplina:
    med = media(lc.nota_efetiva for lc in lancamentos)
    notas_lancadas = sum(1 for lc in lancamentos if lc.nota_efetiva is not None)
    faltas = sum(max(lc.faltas, 0) for lc in lancamentos)
    aulas = sum(lc.aulas_dadas or 0 for lc in lancamentos)
    freq = frequencia(faltas, aulas)

    limite = restantes = projetadas = None
    if considerar_limite_anual:
        carga = carga_estimada(lancamentos, carga_horaria_anual, params.numero_periodos)
        limite = limite_faltas(carga, params.frequencia_minima)
        if limite is not None and carga is not None:
            restantes = limite - faltas
            if aulas > 0:
                projetadas = math.ceil(faltas / aulas * carga - EPS)

    vermelhos: list[str] = []
    amarelos: list[str] = []
    if med is not None:
        if _lt(med, params.media_minima):
            vermelhos.append(f"Média {_fmt(med)} abaixo da mínima ({_fmt(params.media_minima)})")
        elif _lt(med, params.media_minima + params.margem_limitrofe):
            amarelos.append(f"Média {_fmt(med)} no limite (mínima {_fmt(params.media_minima)})")
    if freq is not None:
        if _lt(freq, params.frequencia_minima):
            vermelhos.append(
                f"Frequência {_fmt(freq)}% abaixo da mínima ({_fmt(params.frequencia_minima)}%)"
            )
        elif _lt(freq, params.frequencia_alerta):
            amarelos.append(
                f"Frequência {_fmt(freq)}% abaixo do alerta ({_fmt(params.frequencia_alerta)}%)"
            )
    # Ritmo de faltas acima do limite já aparece como frequência baixa; aqui só o que é
    # irreversível: o limite do ano inteiro foi ultrapassado (reprovação por falta).
    if restantes is not None and restantes < 0:
        vermelhos.append(
            f"Limite anual de faltas ultrapassado ({faltas} de {limite}): reprovação por falta"
        )

    if vermelhos:
        semaforo = Semaforo.VERMELHO
    elif amarelos:
        semaforo = Semaforo.AMARELO
    elif med is None and freq is None:
        semaforo = Semaforo.SEM_DADOS
    else:
        semaforo = Semaforo.VERDE
    return ResumoDisciplina(
        media=med,
        notas_lancadas=notas_lancadas,
        faltas=faltas,
        aulas_dadas=aulas,
        frequencia=freq,
        limite_faltas=limite,
        faltas_restantes=restantes,
        faltas_projetadas=projetadas,
        semaforo=semaforo,
        motivos=tuple(vermelhos + amarelos),
    )


def pior_semaforo(semaforos: Iterable[Semaforo]) -> Semaforo:
    return max(semaforos, key=lambda s: s.gravidade, default=Semaforo.SEM_DADOS)


def classificar_quadrante(
    media_aluno: float | None, frequencia_aluno: float | None, params: Parametros
) -> Quadrante | None:
    """Quadrantes do gráfico faltas × notas: cortes na média mínima e no alerta de frequência."""
    if media_aluno is None or frequencia_aluno is None:
        return None
    nota_ok = _ge(media_aluno, params.media_minima)
    presenca_ok = _ge(frequencia_aluno, params.frequencia_alerta)
    if nota_ok and presenca_ok:
        return Quadrante.BOM_DESEMPENHO
    if presenca_ok:
        return Quadrante.DIFICULDADE_APRENDIZAGEM
    if nota_ok:
        return Quadrante.ATENCAO_FREQUENCIA
    return Quadrante.RISCO_INFREQUENCIA


@dataclass(frozen=True)
class ResumoAluno:
    media_geral: float | None  # média das médias das disciplinas
    frequencia_geral: float | None  # total de faltas ÷ total de aulas dadas
    semaforo: Semaforo
    disciplinas_vermelho: int
    disciplinas_amarelo: int
    disciplinas_abaixo_media: int
    disciplinas_risco_falta: int
    quadrante: Quadrante | None
    motivos: tuple[str, ...] = ()


def resumir_aluno(
    por_disciplina: Mapping[str, ResumoDisciplina], params: Parametros
) -> ResumoAluno:
    """`por_disciplina`: nome da disciplina → resumo (os nomes entram nos motivos)."""
    resumos = list(por_disciplina.values())
    med = media(r.media for r in resumos)
    faltas = sum(r.faltas for r in resumos)
    aulas = sum(r.aulas_dadas for r in resumos)
    freq = frequencia(faltas, aulas)

    abaixo = sum(1 for r in resumos if media_abaixo(r.media, params))
    risco_falta = sum(
        1
        for r in resumos
        if (r.frequencia is not None and _lt(r.frequencia, params.frequencia_minima))
        or (r.faltas_restantes is not None and r.faltas_restantes < 0)
    )
    semaforo = pior_semaforo(r.semaforo for r in resumos)
    motivos = [
        f"{nome}: {motivo}"
        for nome, r in sorted(por_disciplina.items(), key=lambda kv: -kv[1].semaforo.gravidade)
        for motivo in r.motivos
    ]
    if freq is not None and _lt(freq, params.frequencia_minima):
        semaforo = Semaforo.VERMELHO
        motivos.insert(0, f"Frequência geral {_fmt(freq)}% abaixo da mínima")
    return ResumoAluno(
        media_geral=med,
        frequencia_geral=freq,
        semaforo=semaforo,
        disciplinas_vermelho=sum(1 for r in resumos if r.semaforo is Semaforo.VERMELHO),
        disciplinas_amarelo=sum(1 for r in resumos if r.semaforo is Semaforo.AMARELO),
        disciplinas_abaixo_media=abaixo,
        disciplinas_risco_falta=risco_falta,
        quadrante=classificar_quadrante(med, freq, params),
        motivos=tuple(motivos),
    )


# ------------------------------------------------------------------ quedas bruscas
@dataclass(frozen=True)
class AlertaQueda:
    tipo: Literal["nota", "faltas"]
    periodo: int
    referencia: float  # média dos períodos anteriores
    atual: float
    variacao: float  # nota: atual − referência (negativa); faltas: pontos percentuais (positiva)

    @property
    def descricao(self) -> str:
        if self.tipo == "nota":
            return (
                f"Queda de {_fmt(-self.variacao)} pontos no {self.periodo}º período "
                f"({_fmt(self.referencia)} → {_fmt(self.atual)})"
            )
        return (
            f"Faltas subiram {_fmt(self.variacao)} p.p. no {self.periodo}º período "
            f"({_fmt(self.referencia)}% → {_fmt(self.atual)}%)"
        )


def detectar_quedas(lancamentos: Sequence[Lancamento], params: Parametros) -> list[AlertaQueda]:
    """Compara cada período com a média dos anteriores.

    Queda de nota: nota do período (sem recuperação, que mascara o desempenho) pelo menos
    `queda_brusca_limiar` abaixo da média das notas anteriores. Salto de faltas: percentual de
    faltas pelo menos `salto_faltas_pp` pontos acima da média dos percentuais anteriores.
    """
    ordenados = sorted(lancamentos, key=lambda lc: lc.periodo)
    alertas: list[AlertaQueda] = []
    for i, atual in enumerate(ordenados):
        anteriores = ordenados[:i]
        if atual.nota is not None:
            ref = media(lc.nota for lc in anteriores)
            if ref is not None and _ge(ref - atual.nota, params.queda_brusca_limiar):
                alertas.append(
                    AlertaQueda("nota", atual.periodo, ref, atual.nota, atual.nota - ref)
                )
        pct = percentual_faltas(atual.faltas, atual.aulas_dadas)
        if pct is not None:
            ref = media(percentual_faltas(lc.faltas, lc.aulas_dadas) for lc in anteriores)
            if ref is not None and _ge(pct - ref, params.salto_faltas_pp):
                alertas.append(AlertaQueda("faltas", atual.periodo, ref, pct, pct - ref))
    return alertas


# --------------------------------------------------------------------- mapa de calor
@dataclass(frozen=True)
class CelulaMapa:
    media: float | None  # média das médias dos alunos
    alunos_avaliados: int
    abaixo_media: int
    percentual_abaixo: float | None
    frequencia_media: float | None


def celula_mapa(
    medias_alunos: Sequence[float | None],
    frequencias_alunos: Sequence[float | None],
    params: Parametros,
) -> CelulaMapa:
    avaliadas = [m for m in medias_alunos if m is not None]
    abaixo = sum(1 for m in avaliadas if media_abaixo(m, params))
    return CelulaMapa(
        media=media(avaliadas),
        alunos_avaliados=len(avaliadas),
        abaixo_media=abaixo,
        percentual_abaixo=abaixo * 100 / len(avaliadas) if avaliadas else None,
        frequencia_media=media(frequencias_alunos),
    )


# ------------------------------------------------------------------------ simulador
@dataclass(frozen=True)
class Simulacao:
    notas_consideradas: dict[int, float]  # período → nota lançada (efetiva) ou hipotética
    periodos_hipoteticos: tuple[int, ...]
    periodos_restantes: tuple[int, ...]  # sem nota nem hipótese
    media_atual: float | None  # só notas lançadas
    nota_necessaria_restantes: float | None  # nota mínima em cada período restante
    media_projetada: float | None  # restantes repetindo a média atual (ou 0 se não houver)
    nota_necessaria_final: float | None  # na prova final, se a média projetada não bastar
    situacao: SituacaoSimulacao
    mensagem: str
    detalhes: tuple[str, ...] = field(default=())


def _nota_final_necessaria(media_anual: float, params: Parametros) -> float:
    """Média final = peso × média anual + (1 − peso) × prova final ≥ média mínima final."""
    w = params.peso_media_anual
    return max(0.0, _teto((params.media_minima_final - w * media_anual) / (1 - w)))


def simular(
    lancamentos: Sequence[Lancamento],
    params: Parametros,
    hipoteticas: Mapping[int, float] | None = None,
) -> Simulacao:
    """ "Quanto falta para passar?" - nota mínima nos períodos restantes e na prova final.

    Hipóteses só valem para períodos ainda sem nota lançada.
    """
    n = params.numero_periodos
    maximo = params.nota_maxima
    lancadas: dict[int, float] = {}
    for lc in lancamentos:
        efetiva = lc.nota_efetiva
        if efetiva is not None and 1 <= lc.periodo <= n:
            lancadas[lc.periodo] = efetiva
    hipoteses: dict[int, float] = {}
    for periodo, nota in (hipoteticas or {}).items():
        if not 0 <= nota <= maximo:
            raise ValueError(f"Nota hipotética fora da escala: {nota}")
        if 1 <= periodo <= n and periodo not in lancadas:
            hipoteses[periodo] = nota

    consideradas = dict(sorted({**lancadas, **hipoteses}.items()))
    restantes = tuple(p for p in range(1, n + 1) if p not in consideradas)
    media_atual = media(lancadas.values())
    soma = sum(consideradas.values())
    alvo = params.media_minima * n
    k = len(restantes)
    detalhes: list[str] = []

    if k == 0:
        media_anual = soma / n
        if _ge(media_anual, params.media_minima):
            return Simulacao(
                consideradas, tuple(hipoteses), restantes, media_atual, None, media_anual, None,
                SituacaoSimulacao.APROVADO,
                f"Média anual {_fmt(media_anual)}: aprovado na disciplina.",
            )  # fmt: skip
        final = _nota_final_necessaria(media_anual, params)
        situacao = (
            SituacaoSimulacao.DEPENDE_DA_FINAL
            if final <= maximo + EPS
            else SituacaoSimulacao.REPROVADO
        )
        mensagem = (
            f"Média anual {_fmt(media_anual)}: precisa de {_fmt(final)} na prova final."
            if situacao is SituacaoSimulacao.DEPENDE_DA_FINAL
            else f"Média anual {_fmt(media_anual)}: nem com 10 na prova final atinge a mínima."
        )
        return Simulacao(
            consideradas, tuple(hipoteses), restantes, media_atual, None, media_anual,
            final, situacao, mensagem,
        )  # fmt: skip

    necessaria = (alvo - soma) / k
    base_projecao = media(consideradas.values())
    media_projetada = None if base_projecao is None else (soma + base_projecao * k) / n
    final_projetada: float | None = None
    if media_projetada is not None and _lt(media_projetada, params.media_minima):
        final_projetada = _nota_final_necessaria(media_projetada, params)
    rotulo = ", ".join(f"{p}º" for p in restantes)

    if necessaria <= EPS:
        return Simulacao(
            consideradas, tuple(hipoteses), restantes, media_atual, 0.0, media_projetada, None,
            SituacaoSimulacao.APROVADO,
            "A média anual mínima já está garantida, qualquer que seja a nota restante.",
        )  # fmt: skip
    if necessaria <= maximo + EPS:
        nota = _teto(necessaria)
        if media_projetada is not None:
            detalhes.append(
                f"Mantendo a média atual, a média anual projetada é {_fmt(media_projetada)}."
            )
        if final_projetada is not None and final_projetada > maximo + EPS:
            detalhes.append("Nesse ritmo, nem a prova final seria suficiente.")
            final_projetada = None
        elif final_projetada is not None:
            detalhes.append(f"Nesse ritmo, precisará de {_fmt(final_projetada)} na prova final.")
        return Simulacao(
            consideradas, tuple(hipoteses), restantes, media_atual, nota, media_projetada,
            final_projetada, SituacaoSimulacao.POSSIVEL,
            f"Precisa de pelo menos {_fmt(nota)} em cada período restante ({rotulo}).",
            tuple(detalhes),
        )  # fmt: skip

    media_maxima = (soma + maximo * k) / n
    final = _nota_final_necessaria(media_maxima, params)
    if final <= maximo + EPS:
        return Simulacao(
            consideradas, tuple(hipoteses), restantes, media_atual, None, media_projetada,
            final, SituacaoSimulacao.DEPENDE_DA_FINAL,
            f"Mesmo com 10 nos períodos restantes ({rotulo}), a média anual seria "
            f"{_fmt(media_maxima)}: dependerá da prova final (mínimo {_fmt(final)} nesse "
            "cenário).",
        )  # fmt: skip
    return Simulacao(
        consideradas, tuple(hipoteses), restantes, media_atual, None, media_projetada, None,
        SituacaoSimulacao.REPROVADO,
        "Não é mais possível atingir a média mínima, nem com a prova final.",
    )  # fmt: skip
