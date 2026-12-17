from __future__ import annotations

from typing import Any, cast

from sqlalchemy import CursorResult, func, select, update

from app.models.academic import Disciplina, PeriodoLetivo, RegistroAcademico
from app.models.enums import PerfilUsuario
from scraper.mock import MockSigeCollector
from tests.conftest import Api, popular_com_mock
from tests.test_api_painel import alunos_da_turma, ids


async def periodos(api: Api) -> dict[int, int]:
    async with api.sm() as s:
        return {
            p.ordem: p.id
            for p in await s.scalars(select(PeriodoLetivo).where(PeriodoLetivo.ano_letivo == 2026))
        }


async def criar_conselho(
    api: Api, headers: dict[str, str], turma_id: int, periodo_id: int, **extra: Any
) -> dict[str, Any]:
    r = await api.client.post(
        "/api/conselhos",
        headers=headers,
        json={"turma_id": turma_id, "periodo_id": periodo_id, **extra},
    )
    assert r.status_code == 201, r.text
    corpo: dict[str, Any] = r.json()
    return corpo


def encaminhamento(aluno_id: int, **extra: Any) -> dict[str, Any]:
    return {
        "aluno_id": aluno_id,
        "tipo": "monitoria",
        "descricao": "Monitoria de Matemática às terças.",
        "responsavel_nome": "Prof.ª Regina",
        "prazo": "2026-10-30",
        **extra,
    }


async def test_criar_listar_e_atualizar_conselho(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    conselho = await criar_conselho(
        api, gestor, i["turma:1A"], p[3], data_reuniao="2026-10-05", observacoes_gerais="  Pauta  "
    )
    assert conselho["status"] == "planejado"
    assert conselho["snapshot_id"] is not None
    assert conselho["observacoes_gerais"] == "Pauta"
    assert conselho["turma"]["nome"] == "1º Ano A" and conselho["periodo"]["ordem"] == 3
    assert conselho["encaminhamentos"] == []

    repetido = await api.client.post(
        "/api/conselhos", headers=gestor, json={"turma_id": i["turma:1A"], "periodo_id": p[3]}
    )
    assert repetido.status_code == 409 and repetido.json()["codigo"] == "conselho_existente"
    invalido = await api.client.post(
        "/api/conselhos", headers=gestor, json={"turma_id": i["turma:1A"], "periodo_id": 9999}
    )
    assert invalido.status_code == 422
    sem_turma = await api.client.post(
        "/api/conselhos", headers=gestor, json={"turma_id": 9999, "periodo_id": p[3]}
    )
    assert sem_turma.status_code == 404

    await criar_conselho(api, gestor, i["turma:2B"], p[3])
    lista = (await api.client.get("/api/conselhos", headers=gestor)).json()
    assert {c["turma"]["nome"] for c in lista} == {"1º Ano A", "2º Ano B"}
    filtrada = await api.client.get(
        "/api/conselhos", headers=gestor, params={"turma_id": i["turma:1A"]}
    )
    assert [c["id"] for c in filtrada.json()] == [conselho["id"]]

    url = f"/api/conselhos/{conselho['id']}"
    r = await api.client.patch(url, headers=gestor, json={"status": "em_andamento"})
    assert r.status_code == 200 and r.json()["status"] == "em_andamento"
    r = await api.client.patch(url, headers=gestor, json={"status": None})
    assert r.status_code == 422
    r = await api.client.patch(url, headers=gestor, json={"status": "encerrado"})
    assert r.status_code == 422
    assert (await api.client.get("/api/conselhos/9999", headers=gestor)).status_code == 404


async def test_pauta_do_modo_telao(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    conselho = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    url = f"/api/conselhos/{conselho['id']}/pauta"

    pauta = (await api.client.get(url, headers=gestor)).json()
    assert pauta["base_dados"] == "atual" and pauta["ordem"] == "risco"
    assert pauta["periodo_referencia"] == 3
    itens = pauta["itens"]
    assert len(itens) == pauta["kpis"]["alunos"] > 20
    assert [it["posicao"] for it in itens] == list(range(1, len(itens) + 1))
    gravidade = {"vermelho": 3, "amarelo": 2, "verde": 1, "sem_dados": 0}
    niveis = [gravidade[it["resumo"]["semaforo"]] for it in itens]
    assert niveis == sorted(niveis, reverse=True)
    assert len(itens[0]["disciplinas"]) == 8
    assert all(it["memoria"] is None for it in itens)  # não há conselho anterior

    chamada = (await api.client.get(url, headers=gestor, params={"ordem": "chamada"})).json()
    numeros = [it["numero_chamada"] for it in chamada["itens"]]
    assert numeros == sorted(numeros)
    nomes = [
        it["nome"]
        for it in (await api.client.get(url, headers=gestor, params={"ordem": "nome"})).json()[
            "itens"
        ]
    ]
    assert nomes == sorted(nomes)
    r = await api.client.get(url, headers=gestor, params={"ordem": "sorteio"})
    assert r.status_code == 422


async def test_ata_viva_encaminhamentos(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    conselho = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    url = f"/api/conselhos/{conselho['id']}/encaminhamentos"
    aluno_1a, _ = (await alunos_da_turma(api, i["turma:1A"]))[0]
    aluno_2b, _ = (await alunos_da_turma(api, i["turma:2B"]))[0]

    r = await api.client.post(url, headers=gestor, json=encaminhamento(aluno_1a.id))
    assert r.status_code == 201, r.text
    criado = r.json()
    assert criado["status"] == "pendente" and criado["eficacia"] == "nao_avaliado"
    assert criado["aluno_nome"] == aluno_1a.nome_exibicao
    assert criado["criado_por_nome"]

    fora = await api.client.post(url, headers=gestor, json=encaminhamento(aluno_2b.id))
    assert fora.status_code == 422 and fora.json()["codigo"] == "aluno_invalido"
    responsavel = await api.client.post(
        url, headers=gestor, json=encaminhamento(aluno_1a.id, responsavel_id=9999)
    )
    assert responsavel.status_code == 422 and responsavel.json()["codigo"] == "responsavel_invalido"
    curta = await api.client.post(
        url, headers=gestor, json=encaminhamento(aluno_1a.id, descricao="x")
    )
    assert curta.status_code == 422
    tipo = await api.client.post(
        url, headers=gestor, json=encaminhamento(aluno_1a.id, tipo="multa")
    )
    assert tipo.status_code == 422

    editar = f"/api/encaminhamentos/{criado['id']}"
    r = await api.client.patch(
        editar, headers=gestor, json={"status": "em_andamento", "prazo": None}
    )
    assert (
        r.status_code == 200 and r.json()["status"] == "em_andamento" and r.json()["prazo"] is None
    )
    r = await api.client.patch(editar, headers=gestor, json={"descricao": None})
    assert r.status_code == 422

    detalhe = (await api.client.get(f"/api/conselhos/{conselho['id']}", headers=gestor)).json()
    assert detalhe["total_encaminhamentos"] == 1 and detalhe["encaminhamentos_pendentes"] == 1
    pauta = (await api.client.get(f"/api/conselhos/{conselho['id']}/pauta", headers=gestor)).json()
    item = next(it for it in pauta["itens"] if it["aluno_id"] == aluno_1a.id)
    assert [e["id"] for e in item["encaminhamentos"]] == [criado["id"]]

    # Conselho concluído: ata fechada para inclusão/exclusão, acompanhamento continua.
    r = await api.client.patch(
        f"/api/conselhos/{conselho['id']}", headers=gestor, json={"status": "concluido"}
    )
    assert r.status_code == 200
    r = await api.client.post(url, headers=gestor, json=encaminhamento(aluno_1a.id))
    assert r.status_code == 409 and r.json()["codigo"] == "conselho_concluido"
    assert (await api.client.delete(editar, headers=gestor)).status_code == 409
    r = await api.client.patch(
        editar, headers=gestor, json={"eficacia": "efetivo", "avaliacao_resultado": "Melhorou."}
    )
    assert r.status_code == 200 and r.json()["eficacia"] == "efetivo"

    await api.client.patch(
        f"/api/conselhos/{conselho['id']}", headers=gestor, json={"status": "em_andamento"}
    )
    assert (await api.client.delete(editar, headers=gestor)).status_code == 204
    assert (await api.client.patch(editar, headers=gestor, json={})).status_code == 404


async def test_memoria_do_conselho_anterior_e_base_congelada(
    api: Api, gabarito: MockSigeCollector
) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    anterior = await criar_conselho(api, gestor, i["turma:1A"], p[2])
    aluno, _ = (await alunos_da_turma(api, i["turma:1A"]))[0]
    enc = (
        await api.client.post(
            f"/api/conselhos/{anterior['id']}/encaminhamentos",
            headers=gestor,
            json=encaminhamento(aluno.id, tipo="convocar_responsaveis"),
        )
    ).json()
    url_pauta = f"/api/conselhos/{anterior['id']}/pauta"
    antes = (await api.client.get(url_pauta, headers=gestor)).json()
    item_antes = next(it for it in antes["itens"] if it["aluno_id"] == aluno.id)
    concluido = await api.client.patch(
        f"/api/conselhos/{anterior['id']}", headers=gestor, json={"status": "concluido"}
    )
    snapshot_reuniao = concluido.json()["snapshot_id"]

    # Nova sincronização e uma nota corrigida no SIGE depois da reunião.
    await popular_com_mock(api.sm)
    async with api.sm() as s:
        mat = await s.scalar(select(Disciplina.id).where(Disciplina.codigo_sige == "MAT"))
        r = RegistroAcademico
        corrigidos = await s.execute(
            update(r)
            .where(
                r.aluno_id == aluno.id,
                r.disciplina_id == mat,
                r.is_current.is_(True),
                r.periodo_id == p[1],
            )
            .values(nota=0.0, nota_recuperacao=None)
        )
        assert cast(CursorResult[Any], corrigidos).rowcount == 1
        await s.commit()
        assert (await s.scalar(select(func.max(r.snapshot_id)))) > snapshot_reuniao

    congelada = (await api.client.get(url_pauta, headers=gestor)).json()
    assert congelada["base_dados"] == "congelada"
    item = next(it for it in congelada["itens"] if it["aluno_id"] == aluno.id)
    assert item["resumo"] == item_antes["resumo"]  # a ata mostra o que foi discutido

    painel = (
        await api.client.get(
            f"/api/painel/turmas/{i['turma:1A']}", headers=gestor, params={"periodo": 2}
        )
    ).json()
    linha = next(a for a in painel["alunos"] if a["aluno_id"] == aluno.id)
    mat_atual = next(d for d in linha["disciplinas"] if d["disciplina_id"] == mat)
    mat_reuniao = next(d for d in item["disciplinas"] if d["disciplina_id"] == mat)
    assert mat_atual["media"] < mat_reuniao["media"]

    atual = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    memoria = (await api.client.get(f"/api/conselhos/{atual['id']}/memoria", headers=gestor)).json()
    assert memoria["conselho_anterior"]["id"] == anterior["id"]
    assert memoria["por_status"]["pendente"] == 1
    assert memoria["por_eficacia"]["nao_avaliado"] == 1
    [m] = memoria["alunos"]
    assert m["aluno_id"] == aluno.id and [e["id"] for e in m["encaminhamentos"]] == [enc["id"]]
    assert m["antes"] == item_antes["resumo"]
    assert m["agora"] is not None
    assert m["variacao_media"] == m["agora"]["media_geral"] - m["antes"]["media_geral"]

    pauta_atual = (
        await api.client.get(f"/api/conselhos/{atual['id']}/pauta", headers=gestor)
    ).json()
    com_memoria = [it for it in pauta_atual["itens"] if it["memoria"]]
    assert len(com_memoria) == len(pauta_atual["itens"])  # comparação para todos os alunos
    alvo = next(it for it in com_memoria if it["aluno_id"] == aluno.id)
    assert alvo["memoria"]["encaminhamentos"][0]["tipo"] == "convocar_responsaveis"

    ficha = (await api.client.get(f"/api/painel/alunos/{aluno.id}", headers=gestor)).json()
    assert [e["id"] for e in ficha["encaminhamentos"]] == [enc["id"]]

    sem_anterior = await criar_conselho(api, gestor, i["turma:1B"], p[3])
    vazia = (
        await api.client.get(f"/api/conselhos/{sem_anterior['id']}/memoria", headers=gestor)
    ).json()
    assert vazia["conselho_anterior"] is None and vazia["alunos"] == []


async def test_rbac_do_conselho(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    c_1a = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    c_2a = await criar_conselho(api, gestor, i["turma:2A"], p[3])
    aluno_2a, _ = (await alunos_da_turma(api, i["turma:2A"]))[0]
    enc = (
        await api.client.post(
            f"/api/conselhos/{c_2a['id']}/encaminhamentos",
            headers=gestor,
            json=encaminhamento(aluno_2a.id),
        )
    ).json()

    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": i["turma:2A"], "disciplina_id": i["disc:MAT"]}],
    )
    assert [c["id"] for c in (await api.client.get("/api/conselhos", headers=prof)).json()] == [
        c_2a["id"]
    ]
    pauta = await api.client.get(f"/api/conselhos/{c_2a['id']}/pauta", headers=prof)
    assert pauta.status_code == 200
    assert all(len(it["disciplinas"]) == 1 for it in pauta.json()["itens"])
    assert (await api.client.get(f"/api/conselhos/{c_1a['id']}", headers=prof)).status_code == 403
    proibidos = [
        await api.client.post(
            "/api/conselhos", headers=prof, json={"turma_id": i["turma:2A"], "periodo_id": p[2]}
        ),
        await api.client.patch(f"/api/conselhos/{c_2a['id']}", headers=prof, json={}),
        await api.client.post(
            f"/api/conselhos/{c_2a['id']}/encaminhamentos",
            headers=prof,
            json=encaminhamento(aluno_2a.id),
        ),
        await api.client.patch(f"/api/encaminhamentos/{enc['id']}", headers=prof, json={}),
        await api.client.delete(f"/api/encaminhamentos/{enc['id']}", headers=prof),
    ]
    assert [r.status_code for r in proibidos] == [403] * 5

    coord = await api.novo_usuario_logado(
        "coord@escola.local",
        PerfilUsuario.COORDENACAO,
        escopos=[{"curso_id": i["curso:EM-TEC-INF"]}],
    )
    r = await api.client.patch(
        f"/api/encaminhamentos/{enc['id']}", headers=coord, json={"status": "concluido"}
    )
    assert r.status_code == 200
    r = await api.client.post(
        "/api/conselhos", headers=coord, json={"turma_id": i["turma:1A"], "periodo_id": p[2]}
    )
    assert r.status_code == 403
    r = await api.client.patch(
        f"/api/conselhos/{c_1a['id']}", headers=coord, json={"status": "concluido"}
    )
    assert r.status_code == 403
    assert (
        await api.client.get(f"/api/conselhos/{c_1a['id']}/memoria", headers=coord)
    ).status_code == 403


async def test_lista_de_encaminhamentos_e_auditoria(api: Api, gabarito: MockSigeCollector) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    i, p = await ids(api), await periodos(api)
    c_1a = await criar_conselho(api, gestor, i["turma:1A"], p[3])
    c_2a = await criar_conselho(api, gestor, i["turma:2A"], p[3])
    aluno_1a, _ = (await alunos_da_turma(api, i["turma:1A"]))[0]
    aluno_2a, _ = (await alunos_da_turma(api, i["turma:2A"]))[0]
    for conselho, aluno, prazo in (
        (c_1a, aluno_1a, "2020-01-10"),
        (c_2a, aluno_2a, "2099-01-10"),
        (c_2a, aluno_2a, None),
    ):
        r = await api.client.post(
            f"/api/conselhos/{conselho['id']}/encaminhamentos",
            headers=gestor,
            json=encaminhamento(aluno.id, prazo=prazo),
        )
        assert r.status_code == 201

    lista = (await api.client.get("/api/encaminhamentos", headers=gestor)).json()
    assert [e["prazo"] for e in lista] == ["2020-01-10", "2099-01-10", None]
    assert [e["vencido"] for e in lista] == [True, False, False]
    assert lista[0]["turma_nome"] == "1º Ano A" and lista[0]["conselho_status"] == "planejado"
    vencidos = await api.client.get(
        "/api/encaminhamentos", headers=gestor, params={"apenas_vencidos": True}
    )
    assert len(vencidos.json()) == 1
    por_turma = await api.client.get(
        "/api/encaminhamentos",
        headers=gestor,
        params={"turma_id": i["turma:2A"], "status": ["pendente", "em_andamento"]},
    )
    assert len(por_turma.json()) == 2

    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": i["turma:1A"], "disciplina_id": i["disc:MAT"]}],
    )
    visiveis = (await api.client.get("/api/encaminhamentos", headers=prof)).json()
    assert {e["turma_nome"] for e in visiveis} == {"1º Ano A"}

    assert (await api.client.get("/api/auditoria", headers=prof)).status_code == 403
    pagina = (await api.client.get("/api/auditoria", headers=gestor)).json()
    assert pagina["total"] == len(pagina["itens"]) == 2  # um login de cada usuário
    assert {i["acao"] for i in pagina["itens"]} == {"login_sucesso"}
    filtrada = await api.client.get(
        "/api/auditoria",
        headers=gestor,
        params={"acao": "login_sucesso", "usuario_email": "PROF@", "limite": 1},
    )
    corpo = filtrada.json()
    assert corpo["total"] == 1 and corpo["itens"][0]["usuario_email"] == "prof@escola.local"
    assert all("senha" not in str(i["detalhes"]).lower() for i in pagina["itens"])
