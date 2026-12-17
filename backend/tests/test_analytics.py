from __future__ import annotations

import pytest

from analytics import (
    Lancamento,
    Parametros,
    Quadrante,
    ResumoDisciplina,
    Semaforo,
    SituacaoSimulacao,
    carga_estimada,
    celula_mapa,
    classificar_quadrante,
    detectar_quedas,
    frequencia,
    limite_faltas,
    media,
    nota_efetiva,
    percentual_faltas,
    pior_semaforo,
    resumir_aluno,
    resumir_disciplina,
    simular,
)

P = Parametros()


def lc(periodo: int, nota: float | None, faltas: int = 0, aulas: int | None = 20, **kw: object):
    return Lancamento(periodo=periodo, nota=nota, faltas=faltas, aulas_dadas=aulas, **kw)  # type: ignore[arg-type]


# ------------------------------------------------------------------------- básicos
def test_frequencia_sem_aulas_nao_divide_por_zero() -> None:
    assert frequencia(3, 0) is None
    assert frequencia(0, None) is None
    assert percentual_faltas(2, 0) is None
    assert frequencia(10, 40) == 75.0
    assert frequencia(50, 40) == 0.0  # faltas acima das aulas: limitado a 0%
    assert frequencia(-1, 40) == 100.0


def test_nota_nula_nao_e_zero() -> None:
    assert media([None, None]) is None
    assert media([8.0, None, 6.0]) == 7.0
    assert nota_efetiva(None, None) is None
    assert nota_efetiva(4.0, None) == 4.0
    assert nota_efetiva(4.0, 6.5) == 6.5
    assert nota_efetiva(7.0, 5.0) == 7.0  # recuperação só substitui se for maior
    assert nota_efetiva(None, 6.0) == 6.0


def test_limite_anual_de_faltas() -> None:
    assert limite_faltas(80, 75) == 20
    assert limite_faltas(160, 75) == 40
    assert limite_faltas(81, 75) == 20
    assert limite_faltas(0, 75) is None
    assert limite_faltas(None, 75) is None
    lancs = [
        Lancamento(1, nota=7, aulas_dadas=18, aulas_previstas=20),
        Lancamento(2, nota=7, aulas_dadas=19, aulas_previstas=20),
    ]
    assert carga_estimada(lancs, None, 4) == 80
    assert carga_estimada(lancs, 160, 4) == 160
    assert carga_estimada([Lancamento(1, 7)], None, 4) is None


def test_parametros_invalidos() -> None:
    with pytest.raises(ValueError):
        Parametros(frequencia_minima=85, frequencia_alerta=80)
    with pytest.raises(ValueError):
        Parametros(peso_media_anual=1)
    with pytest.raises(ValueError):
        Parametros(numero_periodos=0)


# ------------------------------------------------------------------------ semáforo
def test_media_exatamente_na_minima_nao_e_vermelho() -> None:
    # 6,1 + 5,8 + 6,1 em ponto flutuante dá 5,999999999999999
    r = resumir_disciplina([lc(1, 6.1), lc(2, 5.8), lc(3, 6.1)], P)
    assert r.media == pytest.approx(6.0)
    assert r.semaforo is Semaforo.AMARELO
    assert "no limite" in r.motivos[0]


def test_faixas_de_media() -> None:
    assert resumir_disciplina([lc(1, 5.99)], P).semaforo is Semaforo.VERMELHO
    assert resumir_disciplina([lc(1, 6.49)], P).semaforo is Semaforo.AMARELO
    assert resumir_disciplina([lc(1, 6.5)], P).semaforo is Semaforo.VERDE


def test_frequencia_exatamente_75_e_80() -> None:
    exata_75 = resumir_disciplina([lc(1, 8.0, faltas=10, aulas=40)], P)
    assert exata_75.frequencia == 75.0
    assert exata_75.semaforo is Semaforo.AMARELO  # no limite: alerta, não reprovação
    exata_80 = resumir_disciplina([lc(1, 8.0, faltas=8, aulas=40)], P)
    assert exata_80.semaforo is Semaforo.VERDE
    abaixo = resumir_disciplina([lc(1, 8.0, faltas=11, aulas=40)], P)
    assert abaixo.semaforo is Semaforo.VERMELHO
    assert "Frequência 72,5%" in abaixo.motivos[0]


def test_faltas_restantes_no_limite_exato() -> None:
    no_limite = resumir_disciplina(
        [lc(1, 8.0, faltas=10, aulas=20), lc(2, 8.0, faltas=10, aulas=60)], P, 80
    )
    assert no_limite.limite_faltas == 20
    assert no_limite.faltas_restantes == 0
    assert no_limite.frequencia == 75.0
    assert no_limite.semaforo is Semaforo.AMARELO

    passou = resumir_disciplina(
        [lc(1, 8.0, faltas=10, aulas=20), lc(2, 8.0, faltas=11, aulas=60)], P, 80
    )
    assert passou.faltas_restantes == -1
    assert passou.semaforo is Semaforo.VERMELHO
    assert any("reprovação por falta" in m for m in passou.motivos)


def test_faltas_projetadas_no_ritmo_atual() -> None:
    r = resumir_disciplina([lc(1, 7.0, faltas=2, aulas=20)], P, 80)
    assert r.faltas_restantes == 18
    assert r.faltas_projetadas == 8
    sem_limite = resumir_disciplina([lc(1, 7.0, faltas=2, aulas=20)], P, 80,
                                    considerar_limite_anual=False)  # fmt: skip
    assert sem_limite.limite_faltas is None and sem_limite.faltas_restantes is None


def test_sem_dados_e_aulas_zeradas() -> None:
    vazio = resumir_disciplina([lc(1, None, aulas=0)], P)
    assert vazio.semaforo is Semaforo.SEM_DADOS
    assert vazio.media is None and vazio.frequencia is None
    so_nota = resumir_disciplina([lc(1, 9.0, aulas=None)], P)
    assert so_nota.semaforo is Semaforo.VERDE
    assert resumir_disciplina([], P).semaforo is Semaforo.SEM_DADOS


def test_resumo_do_aluno() -> None:
    discs = {
        "Matemática": resumir_disciplina([lc(1, 4.0)], P),
        "História": resumir_disciplina([lc(1, 6.2)], P),
        "Inglês": resumir_disciplina([lc(1, 9.0)], P),
        "Artes": resumir_disciplina([lc(1, None, aulas=0)], P),
    }
    aluno = resumir_aluno(discs, P)
    assert aluno.semaforo is Semaforo.VERMELHO
    assert aluno.media_geral == pytest.approx((4.0 + 6.2 + 9.0) / 3)
    assert aluno.disciplinas_vermelho == 1 and aluno.disciplinas_amarelo == 1
    assert aluno.disciplinas_abaixo_media == 1
    assert aluno.motivos[0].startswith("Matemática:")
    assert pior_semaforo([]) is Semaforo.SEM_DADOS


def test_frequencia_geral_ponderada_pelas_aulas() -> None:
    discs = {
        "A": resumir_disciplina([lc(1, 8.0, faltas=0, aulas=10)], P),
        "B": resumir_disciplina([lc(1, 8.0, faltas=30, aulas=90)], P),
    }
    aluno = resumir_aluno(discs, P)
    assert aluno.frequencia_geral == pytest.approx(70.0)
    assert aluno.semaforo is Semaforo.VERMELHO
    assert aluno.disciplinas_risco_falta == 1
    assert aluno.quadrante is Quadrante.ATENCAO_FREQUENCIA


# ---------------------------------------------------------------------- quadrantes
@pytest.mark.parametrize(
    ("media_aluno", "freq", "esperado"),
    [
        (6.0, 80.0, Quadrante.BOM_DESEMPENHO),  # limites exatos contam como "ok"
        (5.9, 95.0, Quadrante.DIFICULDADE_APRENDIZAGEM),
        (4.0, 60.0, Quadrante.RISCO_INFREQUENCIA),
        (8.0, 79.9, Quadrante.ATENCAO_FREQUENCIA),
        (None, 90.0, None),
        (7.0, None, None),
    ],
)
def test_quadrantes(
    media_aluno: float | None, freq: float | None, esperado: Quadrante | None
) -> None:
    assert classificar_quadrante(media_aluno, freq, P) is esperado
    if esperado:
        assert esperado.rotulo


# -------------------------------------------------------------------------- quedas
def test_queda_de_exatamente_dois_pontos_dispara_alerta() -> None:
    alertas = detectar_quedas([lc(1, 8.0), lc(2, 7.0), lc(3, 5.5)], P)
    assert len(alertas) == 1
    alerta = alertas[0]
    assert (alerta.tipo, alerta.periodo) == ("nota", 3)
    assert alerta.referencia == 7.5 and alerta.variacao == -2.0
    assert "Queda de 2,0 pontos no 3º período" in alerta.descricao


def test_queda_menor_que_o_limiar_e_primeiro_periodo_nao_alertam() -> None:
    assert detectar_quedas([lc(1, 8.0), lc(2, 6.1)], P) == []
    assert detectar_quedas([lc(1, 0.0)], P) == []


def test_quedas_ignoram_notas_nulas_e_usam_nota_sem_recuperacao() -> None:
    lancs = [
        lc(1, 8.0),
        lc(2, None),
        Lancamento(3, nota=5.0, nota_recuperacao=9.0, aulas_dadas=20),
    ]
    alertas = detectar_quedas(lancs, P)
    assert [(a.tipo, a.periodo, a.atual) for a in alertas] == [("nota", 3, 5.0)]


def test_salto_de_faltas() -> None:
    lancs = [lc(1, 7.0, faltas=1, aulas=20), lc(2, 7.0, faltas=1, aulas=20),
             lc(3, 7.0, faltas=4, aulas=20), lc(4, 7.0, faltas=9, aulas=0)]  # fmt: skip
    alertas = detectar_quedas(lancs, P)
    assert [(a.tipo, a.periodo) for a in alertas] == [("faltas", 3)]
    assert alertas[0].variacao == pytest.approx(15.0)  # 5% → 20%: exatamente o limiar
    assert "p.p." in alertas[0].descricao


# -------------------------------------------------------------------- mapa de calor
def test_celula_do_mapa_de_calor() -> None:
    celula = celula_mapa([5.0, 6.0, 8.0, None], [90.0, None, 70.0, 80.0], P)
    assert celula.alunos_avaliados == 3
    assert celula.abaixo_media == 1
    assert celula.percentual_abaixo == pytest.approx(100 / 3)
    assert celula.media == pytest.approx(19 / 3)
    assert celula.frequencia_media == 80.0
    vazia = celula_mapa([None], [None], P)
    assert vazia.media is None and vazia.percentual_abaixo is None and vazia.alunos_avaliados == 0


# ------------------------------------------------------------------------ simulador
def test_simulador_nota_necessaria_nos_periodos_restantes() -> None:
    s = simular([lc(1, 5.0), lc(2, 5.0)], P)
    assert s.situacao is SituacaoSimulacao.POSSIVEL
    assert s.periodos_restantes == (3, 4)
    assert s.nota_necessaria_restantes == 7.0
    assert s.media_projetada == 5.0
    assert s.nota_necessaria_final == 5.0  # (5 − 0,6×5) ÷ 0,4
    assert "7,0" in s.mensagem


def test_simulador_arredonda_para_cima() -> None:
    s = simular([lc(1, 5.5), lc(2, 5.6)], P)
    assert s.nota_necessaria_restantes == 6.5  # 6,45 → 6,5


def test_simulador_aprovado_antecipadamente_e_no_limite() -> None:
    assert simular([lc(1, 9.0), lc(2, 9.0), lc(3, 9.0)], P).situacao is SituacaoSimulacao.APROVADO
    fechado = simular([lc(p, 6.0) for p in (1, 2, 3, 4)], P)
    assert fechado.situacao is SituacaoSimulacao.APROVADO
    assert fechado.media_projetada == 6.0


def test_simulador_depende_da_final() -> None:
    s = simular([lc(1, 4.0), lc(2, 4.0), lc(3, 4.0)], P)
    assert s.situacao is SituacaoSimulacao.DEPENDE_DA_FINAL
    assert s.nota_necessaria_restantes is None
    assert s.nota_necessaria_final == 4.3  # média máx. 5,5 → (5 − 3,3) ÷ 0,4 = 4,25 → 4,3

    fechado = simular([lc(p, 5.0) for p in (1, 2, 3, 4)], P)
    assert fechado.situacao is SituacaoSimulacao.DEPENDE_DA_FINAL
    assert fechado.nota_necessaria_final == 5.0


def test_simulador_reprovado() -> None:
    assert simular([lc(p, 0.0) for p in (1, 2, 3, 4)], P).situacao is SituacaoSimulacao.REPROVADO
    exigente = Parametros(peso_media_anual=0.8)
    s = simular([lc(1, 0.0), lc(2, 0.0), lc(3, 0.0)], exigente)
    assert s.situacao is SituacaoSimulacao.REPROVADO


def test_simulador_usa_recuperacao_e_trata_nota_nula_como_restante() -> None:
    lancs = [Lancamento(1, nota=4.0, nota_recuperacao=6.0), lc(2, None), lc(3, 6.0)]
    s = simular(lancs, P)
    assert s.notas_consideradas == {1: 6.0, 3: 6.0}
    assert s.periodos_restantes == (2, 4)
    assert s.media_atual == 6.0
    assert s.nota_necessaria_restantes == 6.0


def test_simulador_com_hipoteses() -> None:
    s = simular([lc(1, 5.0), lc(2, 5.0)], P, {3: 8.0, 1: 10.0, 9: 10.0})
    assert s.periodos_hipoteticos == (3,)  # período 1 já tem nota; 9 não existe
    assert s.notas_consideradas == {1: 5.0, 2: 5.0, 3: 8.0}
    assert s.nota_necessaria_restantes == 6.0
    todas = simular([lc(1, 5.0), lc(2, 5.0)], P, {3: 7.0, 4: 7.0})
    assert todas.situacao is SituacaoSimulacao.APROVADO
    with pytest.raises(ValueError):
        simular([], P, {1: 11.0})


def test_simulador_sem_notas_lancadas() -> None:
    s = simular([], P)
    assert s.media_atual is None
    assert s.nota_necessaria_restantes == 6.0
    assert s.situacao is SituacaoSimulacao.POSSIVEL


def test_resumo_aceita_resumos_prontos() -> None:
    r = ResumoDisciplina(None, 0, 0, 0, None, None, None, None, Semaforo.SEM_DADOS)
    assert resumir_aluno({"X": r}, P).semaforo is Semaforo.SEM_DADOS
