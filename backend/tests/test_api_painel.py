from __future__ import annotations

from typing import Any

from sqlalchemy import select

from app.models.academic import Aluno, Curso, Disciplina, Matricula, Turma
from app.models.enums import PerfilUsuario, SituacaoMatricula
from scraper.mock import MockSigeCollector, PerfilSimulado
from tests.conftest import Api


async def ids(api: Api) -> dict[str, int]:
    async with api.sm() as s:
        turmas = {
            f"turma:{t.codigo_sige.split('-')[1]}": t.id for t in await s.scalars(select(Turma))
        }
        discs = {f"disc:{d.codigo_sige}": d.id for d in await s.scalars(select(Disciplina))}
        cursos = {f"curso:{c.codigo_sige}": c.id for c in await s.scalars(select(Curso))}
    return turmas | discs | cursos


async def alunos_da_turma(api: Api, turma_id: int) -> list[tuple[Aluno, Matricula]]:
    async with api.sm() as s:
        return list(
            (
                await s.execute(
                    select(Aluno, Matricula)
                    .join(Matricula, Matricula.aluno_id == Aluno.id)
                    .where(Matricula.turma_id == turma_id)
                )
            ).tuples()
        )


async def test_visao_geral(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    r = await api.client.get("/api/painel/visao-geral", headers=gestor)
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["ano_letivo"] == 2026
    assert v["periodo_referencia"] == 3  # último período com notas
    assert v["recorte"] == "acumulado"
    k = v["kpis"]
    assert k["alunos"] == 164  # 166 matrículas menos 2 transferidos
    assert k["vermelho"] + k["amarelo"] + k["verde"] + k["sem_dados"] == k["alunos"]
    assert k["vermelho"] > 20 and k["verde"] > 20
    assert k["notas_pendentes"] >= 26  # Química do 3º Ano A no 3º período
    assert k["alunos_com_queda"] >= 6

    mapa = v["mapa_calor"]
    assert len(mapa["turmas"]) == 6 and len(mapa["disciplinas"]) == 8
    assert len(mapa["celulas"]) == 48
    i = await ids(api)
    linha_2b = [c for c in mapa["celulas"] if c["turma_id"] == i["turma:2B"]]
    pior = max(linha_2b, key=lambda c: c["percentual_abaixo"])
    assert pior["disciplina_id"] == i["disc:FIS"]  # gargalo plantado

    prioritarios = v["alunos_prioritarios"]
    assert 0 < len(prioritarios) <= 15
    assert prioritarios[0]["semaforo"] == "vermelho"
    assert all(q["periodo"] == 3 for q in v["quedas"])
    assert sum(t["alunos"] for t in v["turmas"]) == 164


async def test_visao_geral_com_recorte_e_curso(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    r = await api.client.get(
        "/api/painel/visao-geral", headers=gestor, params={"periodo": 1, "recorte": "periodo"}
    )
    v = r.json()
    assert v["periodo_referencia"] == 1 and v["recorte"] == "periodo"
    assert v["quedas"] == []  # o 1º período não tem anterior para comparar
    r = await api.client.get(
        "/api/painel/visao-geral", headers=gestor, params={"curso_id": i["curso:EM-TEC-INF"]}
    )
    assert {t["nome"] for t in r.json()["turmas"]} == {"2º Ano A", "3º Ano A"}
    r = await api.client.get("/api/painel/visao-geral", headers=gestor, params={"recorte": "x"})
    assert r.status_code == 422


async def test_painel_da_turma_reflete_os_perfis_plantados(
    api: Api, gabarito: MockSigeCollector
) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    perfis: dict[int, PerfilSimulado | None] = {}
    for turma in ("1A", "2B", "3B"):
        for aluno, _ in await alunos_da_turma(api, i[f"turma:{turma}"]):
            perfis[aluno.id] = gabarito.perfil_planejado(aluno.matricula_sige)
        r = await api.client.get(f"/api/painel/turmas/{i[f'turma:{turma}']}", headers=gestor)
        assert r.status_code == 200, r.text
        painel = r.json()
        assert len(painel["disciplinas"]) == 8
        assert sum(painel["quadrantes"].values()) == len(painel["dispersao"])
        for linha in painel["alunos"]:
            perfil = perfis[linha["aluno_id"]]
            resumo = linha["resumo"]
            if perfil is PerfilSimulado.INFREQUENTE:
                assert resumo["semaforo"] == "vermelho"
                assert resumo["frequencia_geral"] < 75
                assert resumo["quadrante"] == "risco_infrequencia"
            elif perfil is PerfilSimulado.EXEMPLAR:
                assert resumo["semaforo"] in ("verde", "amarelo")
                assert resumo["quadrante"] == "bom_desempenho"
            elif perfil is PerfilSimulado.QUEDA_BRUSCA:
                assert linha["quedas"] >= 1
            elif perfil is PerfilSimulado.ATENCAO_FREQUENCIA:
                assert resumo["quadrante"] in ("atencao_frequencia", "risco_infrequencia")
        if turma == "2B":
            assert painel["disciplinas_criticas"][0]["nome"] == "Física"
        if turma == "3B":
            assert [a["situacao"] for a in painel["alunos_inativos"]] == ["transferida"]


async def test_painel_da_turma_filtrado_por_disciplina(
    api: Api, gabarito: MockSigeCollector
) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    url = f"/api/painel/turmas/{i['turma:1A']}"
    r = await api.client.get(url, headers=gestor, params={"disciplina_id": i["disc:MAT"]})
    painel = r.json()
    assert painel["disciplina_filtro"] == i["disc:MAT"]
    assert all(len(a["disciplinas"]) == 1 for a in painel["alunos"])
    assert len(painel["disciplinas_criticas"]) == 8  # ranking sempre da turma inteira

    assert (await api.client.get("/api/painel/turmas/9999", headers=gestor)).status_code == 404
    r = await api.client.get(url, headers=gestor, params={"disciplina_id": 9999})
    assert r.status_code == 404


async def test_ficha_do_aluno(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    alunos = await alunos_da_turma(api, i["turma:3A"])
    aluno = next(
        a for a, _ in alunos
        if gabarito.perfil_planejado(a.matricula_sige) is PerfilSimulado.QUEDA_BRUSCA
    )  # fmt: skip
    r = await api.client.get(f"/api/painel/alunos/{aluno.id}", headers=gestor)
    assert r.status_code == 200, r.text
    ficha = r.json()
    assert ficha["aluno"]["matricula_sige"] == aluno.matricula_sige
    assert ficha["aluno"]["responsavel_nome"]  # gestão vê o responsável
    assert ficha["turma"]["nome"] == "3º Ano A"
    assert ficha["periodo_referencia"] == 3
    assert len(ficha["disciplinas"]) == 8
    assert [e["periodo"] for e in ficha["evolucao"]] == [1, 2, 3]
    assert any(q["tipo"] == "nota" and q["periodo"] == 3 for q in ficha["quedas"])

    quimica = next(d for d in ficha["disciplinas"] if d["nome"] == "Química")
    assert [lc["periodo"] for lc in quimica["lancamentos"]] == [1, 2, 3]
    assert quimica["lancamentos"][2]["nota"] is None  # nota pendente
    assert quimica["simulacao"]["periodos_restantes"] == [3, 4]
    assert all(lc["media_turma"] is not None for lc in quimica["lancamentos"][:2])
    mat = next(d for d in ficha["disciplinas"] if d["nome"] == "Matemática")
    assert mat["simulacao"]["periodos_restantes"] == [4]
    assert mat["resumo"]["limite_faltas"] == 40  # 160 aulas × 25%


async def test_ficha_de_aluno_transferido(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    transferido = next(
        a for a, m in await alunos_da_turma(api, i["turma:1B"])
        if m.situacao is SituacaoMatricula.TRANSFERIDA
    )  # fmt: skip
    ficha = (await api.client.get(f"/api/painel/alunos/{transferido.id}", headers=gestor)).json()
    assert ficha["situacao"] == "transferida"
    assert ficha["outras_turmas"][0]["situacao"] == "transferida"


async def test_simulador(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i = await ids(api)
    aluno, _ = (await alunos_da_turma(api, i["turma:2B"]))[0]
    corpo: dict[str, Any] = {
        "aluno_id": aluno.id,
        "turma_id": i["turma:2B"],
        "disciplina_id": i["disc:FIS"],
        "notas_hipoteticas": {"4": 10},
    }
    r = await api.client.post("/api/painel/simulador", headers=gestor, json=corpo)
    assert r.status_code == 200, r.text
    sim = r.json()
    assert sim["periodos_restantes"] == []
    assert [n["periodo"] for n in sim["notas_consideradas"]] == [1, 2, 3, 4]
    assert sim["notas_consideradas"][3] == {"periodo": 4, "nota": 10.0, "hipotetica": True}
    assert sim["situacao"] in ("aprovado", "depende_da_final", "reprovado")

    invalido = await api.client.post(
        "/api/painel/simulador", headers=gestor, json=corpo | {"notas_hipoteticas": {"4": 11}}
    )
    assert invalido.status_code == 422
    fora = await api.client.post(
        "/api/painel/simulador", headers=gestor, json=corpo | {"turma_id": i["turma:1A"]}
    )
    assert fora.status_code == 404


async def test_escopo_do_professor_e_da_coordenacao(api: Api, gabarito: MockSigeCollector) -> None:
    i = await ids(api)
    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": i["turma:2B"], "disciplina_id": i["disc:FIS"]}],
    )
    v = (await api.client.get("/api/painel/visao-geral", headers=prof)).json()
    assert [t["nome"] for t in v["mapa_calor"]["turmas"]] == ["2º Ano B"]
    assert [d["nome"] for d in v["mapa_calor"]["disciplinas"]] == ["Física"]
    proibido = await api.client.get(f"/api/painel/turmas/{i['turma:1A']}", headers=prof)
    assert proibido.status_code == 403

    aluno_2b, _ = (await alunos_da_turma(api, i["turma:2B"]))[0]
    ficha = (await api.client.get(f"/api/painel/alunos/{aluno_2b.id}", headers=prof)).json()
    assert [d["nome"] for d in ficha["disciplinas"]] == ["Física"]
    assert ficha["aluno"]["responsavel_nome"] is None  # minimização para professores
    aluno_1a, _ = (await alunos_da_turma(api, i["turma:1A"]))[0]
    r = await api.client.get(f"/api/painel/alunos/{aluno_1a.id}", headers=prof)
    assert r.status_code == 404
    r = await api.client.post(
        "/api/painel/simulador",
        headers=prof,
        json={"aluno_id": aluno_2b.id, "turma_id": i["turma:2B"], "disciplina_id": i["disc:MAT"]},
    )
    assert r.status_code == 403

    coord = await api.novo_usuario_logado(
        "coord@escola.local",
        PerfilUsuario.COORDENACAO,
        escopos=[{"curso_id": i["curso:EM-TEC-INF"]}],
    )
    v = (await api.client.get("/api/painel/visao-geral", headers=coord)).json()
    assert {t["nome"] for t in v["turmas"]} == {"2º Ano A", "3º Ano A"}
    aluno_2a, _ = (await alunos_da_turma(api, i["turma:2A"]))[0]
    ficha = (await api.client.get(f"/api/painel/alunos/{aluno_2a.id}", headers=coord)).json()
    assert ficha["aluno"]["responsavel_nome"]


async def test_painel_sem_dados(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    v = (await api.client.get("/api/painel/visao-geral", headers=gestor)).json()
    assert v["periodo_referencia"] is None
    assert v["kpis"]["alunos"] == 0 and v["kpis"]["media_geral"] is None
    assert v["mapa_calor"]["celulas"] == []
