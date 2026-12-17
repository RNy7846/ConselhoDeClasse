"""Coletor simulado: dados escolares realistas e determinísticos, sem acessar o SIGE.

Mesma semente ⇒ mesmos dados, inclusive em coletas incrementais: cada valor deriva de uma
semente própria (aluno × disciplina × período), independente do que mais foi coletado.

Cenário gerado (ano letivo informado):
- 6 turmas (2 cursos), 25–30 alunos cada, 8 disciplinas, N períodos do regime;
  todos os períodos menos o último já têm lançamentos ("conselho do penúltimo período").
- Perfis plantados em cada turma: exemplar, regular, dificuldade de aprendizagem (presente
  com nota baixa), infrequente (nota baixa por faltas), queda brusca no período mais recente
  (com salto de faltas, sinal precoce de evasão), limítrofe (média e frequência no limite) e
  atenção à frequência (faltas altas com boas notas). Turmas 1B e 3B têm um aluno transferido.
- Gargalos coletivos: Física no 2º Ano B e Matemática no 1º Ano A.
- Notas pendentes: Química do 3º Ano A no período mais recente (professor não lançou).

Gatilhos para testar a interface (credenciais fictícias):
- usuário ``captcha`` → CAPTCHA no login;
- senha ``errada``    → credenciais inválidas;
- usuário ``expira``  → sessão expira após a 2ª turma coletada.
Qualquer outro usuário/senha não vazios é aceito.
"""

from __future__ import annotations

import random
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from enum import StrEnum

from scraper.base import AoProgredir, BaseSigeCollector, ConfigColetor
from scraper.errors import (
    CaptchaDetectadoError,
    ErroAutenticacaoSige,
    ErroColetor,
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
from scraper.throttle import LimitadorRequisicoes


class PerfilSimulado(StrEnum):
    EXEMPLAR = "exemplar"
    REGULAR = "regular"
    DIFICULDADE_APRENDIZAGEM = "dificuldade_aprendizagem"
    INFREQUENTE = "infrequente"
    QUEDA_BRUSCA = "queda_brusca"
    LIMITROFE = "limitrofe"
    ATENCAO_FREQUENCIA = "atencao_frequencia"
    TRANSFERIDO = "transferido"


# (código, nome, área, carga horária anual em aulas)
DISCIPLINAS: tuple[tuple[str, str, str, int], ...] = (
    ("LP", "Língua Portuguesa", "Linguagens", 160),
    ("MAT", "Matemática", "Matemática", 160),
    ("FIS", "Física", "Ciências da Natureza", 80),
    ("QUI", "Química", "Ciências da Natureza", 80),
    ("BIO", "Biologia", "Ciências da Natureza", 80),
    ("HIS", "História", "Ciências Humanas", 80),
    ("GEO", "Geografia", "Ciências Humanas", 80),
    ("ING", "Língua Inglesa", "Linguagens", 80),
)

CURSOS = {
    "EM": CursoColetado("EM-REG", "Ensino Médio Regular"),
    "INF": CursoColetado("EM-TEC-INF", "Técnico em Informática Integrado ao Ensino Médio"),
}

# (sufixo do código, nome, série, turno, curso)
TURMAS: tuple[tuple[str, str, str, str, str], ...] = (
    ("1A", "1º Ano A", "1ª série", "Manhã", "EM"),
    ("1B", "1º Ano B", "1ª série", "Tarde", "EM"),
    ("2A", "2º Ano A", "2ª série", "Integral", "INF"),
    ("2B", "2º Ano B", "2ª série", "Tarde", "EM"),
    ("3A", "3º Ano A", "3ª série", "Integral", "INF"),
    ("3B", "3º Ano B", "3ª série", "Tarde", "EM"),
)

GARGALOS: dict[tuple[str, str], float] = {("2B", "FIS"): -2.3, ("1A", "MAT"): -1.4}
TURMAS_COM_TRANSFERIDO = {"1B", "3B"}
NOTAS_PENDENTES = {("3A", "QUI")}  # no período mais recente lançado

PROPORCOES: tuple[tuple[PerfilSimulado, float], ...] = (
    (PerfilSimulado.EXEMPLAR, 0.18),
    (PerfilSimulado.DIFICULDADE_APRENDIZAGEM, 0.12),
    (PerfilSimulado.INFREQUENTE, 0.08),
    (PerfilSimulado.QUEDA_BRUSCA, 0.08),
    (PerfilSimulado.LIMITROFE, 0.10),
    (PerfilSimulado.ATENCAO_FREQUENCIA, 0.06),
)

PRIMEIROS_NOMES = (
    "Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Heloísa",
    "Isabela", "Júlia", "Larissa", "Letícia", "Manuela", "Mariana", "Natália", "Rafaela",
    "Sofia", "Valentina", "Yasmin", "Lívia", "Alice", "Clara", "Lara", "Bianca", "Vitória",
    "Arthur", "Bernardo", "Caio", "Davi", "Enzo", "Felipe", "Gabriel", "Gustavo", "Heitor",
    "Igor", "João Pedro", "Kauã", "Lucas", "Matheus", "Miguel", "Nicolas", "Otávio", "Pedro",
    "Rafael", "Samuel", "Thiago", "Vinícius", "Wesley", "Yuri", "Luan", "Breno", "Cauã",
    "Diego", "Emanuel", "Francisco", "Antônio", "Iago", "Ítalo", "Levi", "Maria Eduarda",
)  # fmt: skip
SOBRENOMES = (
    "Silva", "Santos", "Oliveira", "Souza", "Lima", "Pereira", "Ferreira", "Costa",
    "Rodrigues", "Almeida", "Nascimento", "Carvalho", "Araújo", "Ribeiro", "Gomes", "Martins",
    "Barbosa", "Rocha", "Moreira", "Cavalcante", "Freitas", "Monteiro", "Teixeira", "Mendes",
    "Batista", "Holanda", "Bezerra", "Sampaio", "Pinheiro", "Queiroz", "Macedo", "Farias",
    "Castro", "Brito",
)  # fmt: skip
RESPONSAVEIS = (
    "Maria", "Francisca", "Antônia", "Raimunda", "Luciana", "Patrícia", "Cláudia", "Sandra",
    "José", "João", "Carlos", "Paulo", "Marcos", "Roberto", "Fábio", "Sérgio",
)  # fmt: skip
PROFESSORES = (
    "Helena Duarte", "Marcos Vieira", "Patrícia Leal", "Roberto Antunes", "Sandra Coelho",
    "Tiago Moura", "Cláudia Rangel", "Eduardo Paiva", "Fátima Sales", "Jorge Tavares",
    "Lúcia Prado", "Renato Fontes",
)  # fmt: skip

_NOME_PERIODO = {4: "Bimestre", 3: "Trimestre", 2: "Semestre"}


@dataclass(frozen=True)
class _AlunoPlanejado:
    dto: AlunoColetado
    perfil: PerfilSimulado


def _limitar(valor: float, minimo: float = 0.0, maximo: float = 10.0) -> float:
    return max(minimo, min(maximo, valor))


class MockSigeCollector(BaseSigeCollector):
    modo = "mock"

    def __init__(self, config: ConfigColetor | None = None) -> None:
        self._config = config or ConfigColetor()
        self._seed = self._config.mock_seed
        self._n_periodos = max(1, self._config.numero_periodos)
        self._lancados = max(1, self._n_periodos - 1)
        self._periodo_queda: int | None = self._lancados if self._lancados >= 2 else None
        self._limitador = LimitadorRequisicoes(self._config.mock_intervalo_s)
        self._autenticado = False
        self._expira_apos: int | None = None
        self._turmas_coletadas = 0
        self._rosters: dict[str, list[_AlunoPlanejado]] = {}
        self._params: dict[str, tuple[dict[str, tuple[float, float]], frozenset[str]]] = {}

    # ------------------------------------------------------------------ API
    async def autenticar(self, credenciais: CredenciaisSige) -> None:
        try:
            await self._limitador.aguardar()
            usuario = credenciais.usuario.strip().lower()
            senha = credenciais.senha
            if not usuario or not senha:
                raise ErroAutenticacaoSige("Informe o usuário e a senha do SIGE.")
            if usuario == "captcha":
                raise CaptchaDetectadoError
            if senha == "errada":
                raise ErroAutenticacaoSige
            self._expira_apos = 2 if usuario == "expira" else None
        finally:
            credenciais.descartar()
        self._autenticado = True

    async def listar_periodos(self, ano_letivo: int) -> list[PeriodoColetado]:
        self._exigir_sessao()
        await self._limitador.aguardar()
        inicio, fim = date(ano_letivo, 2, 2), date(ano_letivo, 12, 18)
        passo = (fim - inicio).days / self._n_periodos
        nome = _NOME_PERIODO.get(self._n_periodos, "Período")
        periodos = []
        for i in range(self._n_periodos):
            di = inicio + timedelta(days=round(i * passo))
            df = (
                fim
                if i == self._n_periodos - 1
                else inicio + timedelta(days=round((i + 1) * passo) - 3)
            )
            periodos.append(
                PeriodoColetado(
                    codigo_sige=f"{ano_letivo}-P{i + 1}",
                    ordem=i + 1,
                    nome=f"{i + 1}º {nome}",
                    ano_letivo=ano_letivo,
                    data_inicio=di,
                    data_fim=df,
                    encerrado=i + 1 <= self._lancados,
                )
            )
        return periodos

    async def listar_turmas(self, ano_letivo: int) -> list[TurmaColetada]:
        self._exigir_sessao()
        await self._limitador.aguardar()
        self._garantir_rosters(ano_letivo)
        return [self._turma(ano_letivo, *t) for t in TURMAS]

    async def coletar_turma(
        self,
        turma: TurmaColetada,
        periodos: Sequence[PeriodoColetado],
        ao_progredir: AoProgredir,
    ) -> PacoteTurma:
        self._exigir_sessao()
        self._turmas_coletadas += 1
        if self._expira_apos is not None and self._turmas_coletadas > self._expira_apos:
            self._autenticado = False
            raise SessaoExpiradaError
        self._garantir_rosters(turma.ano_letivo)
        roster = self._rosters.get(turma.codigo_sige)
        if roster is None:
            raise ErroColetor(f"Turma {turma.codigo_sige} não encontrada no SIGE simulado.")
        sufixo = turma.codigo_sige.split("-", 1)[1]
        ordens = sorted(p.ordem for p in periodos if p.ordem <= self._lancados)

        disciplinas = [self._disciplina(sufixo, d) for d in DISCIPLINAS]
        registros: list[RegistroColetado] = []
        for i, (disc, (codigo, _, _, carga)) in enumerate(
            zip(disciplinas, DISCIPLINAS, strict=True)
        ):
            await self._limitador.aguardar()  # simula a latência de uma requisição
            for aluno in roster:
                for ordem in ordens:
                    if aluno.perfil is PerfilSimulado.TRANSFERIDO and ordem > 1:
                        continue
                    registros.append(self._registro(aluno, sufixo, codigo, carga, ordem))
            await ao_progredir(disc.nome, (i + 1) / len(disciplinas))

        avisos = [
            f"{self._nome_disciplina(cod)}: notas do {self._lancados}º período "
            "ainda não lançadas no SIGE."
            for s, cod in sorted(NOTAS_PENDENTES)
            if s == sufixo and self._lancados in ordens
        ]
        if any(p.ordem > self._lancados for p in periodos):
            avisos.append(f"{self._lancados + 1}º período e seguintes ainda sem lançamentos.")
        return PacoteTurma(
            turma=turma,
            disciplinas=disciplinas,
            alunos=[a.dto for a in roster],
            registros=registros,
            avisos=avisos,
        )

    # ------------------------------------------------- apoio a testes/demonstração
    def perfil_planejado(self, matricula: str) -> PerfilSimulado | None:
        """Gabarito do cenário (para testes): perfil plantado para o aluno."""
        for roster in self._rosters.values():
            for aluno in roster:
                if aluno.dto.matricula_sige == matricula:
                    return aluno.perfil
        return None

    @property
    def periodo_queda(self) -> int | None:
        return self._periodo_queda

    # ------------------------------------------------------------- internos
    def _exigir_sessao(self) -> None:
        if not self._autenticado:
            raise SessaoExpiradaError

    @staticmethod
    def _nome_disciplina(codigo: str) -> str:
        return next(nome for cod, nome, _, _ in DISCIPLINAS if cod == codigo)

    @staticmethod
    def _turma(
        ano: int, sufixo: str, nome: str, serie: str, turno: str, curso: str
    ) -> TurmaColetada:
        return TurmaColetada(
            codigo_sige=f"{ano}-{sufixo}",
            nome=nome,
            ano_letivo=ano,
            serie=serie,
            turno=turno,
            curso=CURSOS[curso],
        )

    def _disciplina(self, sufixo: str, d: tuple[str, str, str, int]) -> DisciplinaColetada:
        codigo, nome, area, carga = d
        t_idx = next(i for i, t in enumerate(TURMAS) if t[0] == sufixo)
        d_idx = next(i for i, x in enumerate(DISCIPLINAS) if x[0] == codigo)
        professor = PROFESSORES[(d_idx * 3 + t_idx) % len(PROFESSORES)]
        return DisciplinaColetada(
            codigo_sige=codigo,
            nome=nome,
            area_conhecimento=area,
            professor_nome=f"Prof. {professor}",
            carga_horaria_anual=carga,
        )

    def _distribuir_perfis(self, n: int, rng: random.Random) -> list[PerfilSimulado]:
        perfis: list[PerfilSimulado] = []
        for perfil, proporcao in PROPORCOES:
            perfis += [perfil] * max(1, round(n * proporcao))
        perfis += [PerfilSimulado.REGULAR] * (n - len(perfis))
        rng.shuffle(perfis)
        return perfis

    def _garantir_rosters(self, ano: int) -> None:
        if any(codigo.startswith(f"{ano}-") for codigo in self._rosters):
            return
        usados: set[str] = set()
        for t_idx, (sufixo, *_resto) in enumerate(TURMAS):
            codigo = f"{ano}-{sufixo}"
            rng = random.Random(f"{self._seed}|{codigo}|roster")
            n = rng.randint(25, 30)
            perfis = self._distribuir_perfis(n, rng)
            if sufixo in TURMAS_COM_TRANSFERIDO:
                perfis.append(PerfilSimulado.TRANSFERIDO)
            gerados: list[tuple[str, str | None, str, PerfilSimulado]] = []
            for i, perfil in enumerate(perfis):
                while True:
                    s1, s2 = rng.sample(SOBRENOMES, 2)
                    nome = f"{rng.choice(PRIMEIROS_NOMES)} {s1} {s2}"
                    if nome not in usados:
                        usados.add(nome)
                        break
                nome_social = None
                if sufixo == "2A" and i == 5:
                    nome_social = f"{rng.choice(PRIMEIROS_NOMES)} {s1} {s2}"
                responsavel = f"{rng.choice(RESPONSAVEIS)} {rng.choice(SOBRENOMES)} {s2}"
                gerados.append((nome, nome_social, responsavel, perfil))
            # Matrícula na ordem de geração; número de chamada em ordem alfabética.
            matriculas = {g[0]: f"{ano}{t_idx + 1:02d}{i + 1:03d}" for i, g in enumerate(gerados)}
            roster = []
            for chamada, (nome, nome_social, responsavel, perfil) in enumerate(
                sorted(gerados, key=lambda g: g[0]), start=1
            ):
                roster.append(
                    _AlunoPlanejado(
                        dto=AlunoColetado(
                            matricula_sige=matriculas[nome],
                            nome=nome,
                            nome_social=nome_social,
                            responsavel_nome=responsavel,
                            situacao="transferida"
                            if perfil is PerfilSimulado.TRANSFERIDO
                            else "ativa",
                            numero_chamada=chamada,
                        ),
                        perfil=perfil,
                    )
                )
            self._rosters[codigo] = roster

    def _parametros(
        self, aluno: _AlunoPlanejado
    ) -> tuple[dict[str, tuple[float, float]], frozenset[str]]:
        """(habilidade, taxa de faltas) por disciplina + disciplinas da queda brusca."""
        chave = aluno.dto.matricula_sige
        if chave in self._params:
            return self._params[chave]
        rng = random.Random(f"{self._seed}|{chave}|parametros")
        codigos = [d[0] for d in DISCIPLINAS]
        perfil = aluno.perfil
        dificeis = set(rng.sample(["MAT", "FIS", "QUI", "LP", "BIO"], k=rng.randint(3, 4)))
        faltosas = set(rng.sample(codigos, k=rng.randint(1, 2)))
        queda = frozenset(rng.sample(codigos, k=rng.randint(3, 5)))
        params: dict[str, tuple[float, float]] = {}
        for cod in codigos:
            match perfil:
                case PerfilSimulado.EXEMPLAR:
                    hab, falta = rng.uniform(8.3, 9.6), rng.uniform(0.0, 0.04)
                case PerfilSimulado.DIFICULDADE_APRENDIZAGEM:
                    hab = rng.uniform(3.0, 5.2) if cod in dificeis else rng.uniform(5.8, 7.0)
                    falta = rng.uniform(0.0, 0.06)
                case PerfilSimulado.INFREQUENTE:
                    hab, falta = rng.uniform(2.8, 5.0), rng.uniform(0.30, 0.45)
                case PerfilSimulado.QUEDA_BRUSCA:
                    hab, falta = rng.uniform(7.2, 8.8), rng.uniform(0.02, 0.06)
                case PerfilSimulado.LIMITROFE:
                    hab = rng.uniform(5.4, 6.4)
                    falta = rng.uniform(0.22, 0.27) if cod in faltosas else rng.uniform(0.05, 0.12)
                case PerfilSimulado.ATENCAO_FREQUENCIA:
                    hab, falta = rng.uniform(7.0, 8.8), rng.uniform(0.21, 0.32)
                case _:  # REGULAR e TRANSFERIDO
                    hab, falta = rng.uniform(6.3, 8.2), rng.uniform(0.02, 0.10)
            params[cod] = (hab, falta)
        resultado = (params, queda if perfil is PerfilSimulado.QUEDA_BRUSCA else frozenset())
        self._params[chave] = resultado
        return resultado

    def _registro(
        self, aluno: _AlunoPlanejado, sufixo: str, codigo: str, carga: int, ordem: int
    ) -> RegistroColetado:
        params, queda = self._parametros(aluno)
        hab, falta = params[codigo]
        matricula = aluno.dto.matricula_sige
        rng = random.Random(f"{self._seed}|{matricula}|{codigo}|{ordem}")
        hab += GARGALOS.get((sufixo, codigo), 0.0)

        if aluno.perfil is PerfilSimulado.QUEDA_BRUSCA and self._periodo_queda:
            if ordem == self._periodo_queda:
                falta = max(falta, rng.uniform(0.18, 0.30))  # salto de faltas: alerta de evasão
                if codigo in queda:
                    hab -= rng.uniform(2.6, 4.0)
            elif ordem > self._periodo_queda:
                falta = 0.15
                if codigo in queda:
                    hab -= 1.5

        nota: float | None = round(_limitar(hab + rng.gauss(0, 0.45)), 1)
        previstas = max(1, round(carga / self._n_periodos))
        dadas = max(0, previstas - rng.randint(0, 3))
        taxa = _limitar(falta + rng.gauss(0, 0.015), 0.0, 1.0)
        faltas = min(dadas, max(0, round(dadas * taxa)))

        recuperacao: float | None = None
        if nota is not None and nota < 6.0 and ordem < self._lancados and rng.random() < 0.35:
            recuperacao = round(min(10.0, nota + rng.uniform(1.0, 2.8)), 1)
        if (sufixo, codigo) in NOTAS_PENDENTES and ordem == self._lancados:
            nota = recuperacao = None

        return RegistroColetado(
            matricula_sige=matricula,
            disciplina_codigo=codigo,
            periodo_ordem=ordem,
            nota=nota,
            nota_recuperacao=recuperacao,
            faltas=faltas,
            aulas_dadas=dadas,
            aulas_previstas=previstas,
        )
