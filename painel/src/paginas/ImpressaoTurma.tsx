import { ChevronLeft, Printer } from "lucide-react";
import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { RelatorioAluno } from "../componentes/RelatorioAluno";
import { RetratoTurma } from "../componentes/RetratoTurma";
import { Botao } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { dataHora, nota, pct } from "../lib/formato";
import { NaoEncontrado } from "./NaoEncontrado";
import { useTurmaDaRota } from "./Turma";

type O = "retrato" | "relatorios" | "aluno";

/** Versão para imprimir ou salvar em PDF: gráficos com tamanho fixo, um relatório por página. */
export function ImpressaoTurma() {
  const { dados, criterios } = useSessao();
  const atual = useTurmaDaRota();
  const [busca] = useSearchParams();
  const navegar = useNavigate();
  const o = (busca.get("o") ?? "relatorios") as O;

  useEffect(() => {
    document.title = "Imprimir — Painel Pedagógico";
    return () => {
      document.title = "Painel Pedagógico";
    };
  }, []);

  if (!atual || !dados) return <NaoEncontrado />;
  const { indice, analise: t } = atual;
  const registro = o === "aluno" ? t.turma.alunos[Number(busca.get("a"))] : undefined;
  const alunos = o === "aluno" ? t.alunos.filter((a) => a.aluno === registro) : t.alunos;
  if (o === "aluno" && !alunos.length) return <NaoEncontrado />;

  const rodape = (
    <p className="text-[10px] text-tinta-2">
      {dados.origem === "exemplo" ? "DADOS FICTÍCIOS (exemplo) · " : "Documento com dados pessoais de estudantes: uso restrito à escola · "}
      {dados.escola ?? "Escola"} · ano letivo {dados.anoLetivo} · dados de {dataHora(dados.geradoEm)} · critérios: média {nota(criterios.mediaMinima)}, frequência{" "}
      {pct(criterios.frequenciaMinima, 0)}
    </p>
  );

  return (
    <div className="min-h-screen bg-white">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-borda bg-superficie px-4 py-3 print:hidden">
        <Botao variante="fantasma" icone={ChevronLeft} onClick={() => navegar(-1)}>
          Voltar
        </Botao>
        <span className="text-sm text-tinta-2">
          {o === "retrato" ? "Retrato da turma" : o === "aluno" ? "Relatório do estudante" : `Relatórios de ${alunos.length} estudantes`} · {t.turma.nome}
        </span>
        <Botao variante="primario" icone={Printer} className="ml-auto" onClick={() => window.print()} data-autofoco>
          Imprimir ou salvar em PDF
        </Botao>
      </div>

      <main className="mx-auto max-w-[720px] px-4 py-6 print:max-w-none print:p-0">
        {o === "retrato" ? (
          <RetratoTurma
            analise={t}
            indiceTurma={indice}
            params={criterios}
            impressao
            cabecalho={
              <header className="border-b border-tinta pb-2">
                <h1 className="text-xl font-semibold text-tinta">Retrato da turma — {t.turma.nome}</h1>
                {rodape}
              </header>
            }
          />
        ) : (
          alunos.map((a, i) => (
            <div key={a.aluno.matricula} className={i > 0 ? "quebra-antes mt-10 print:mt-0" : undefined}>
              <RelatorioAluno
                analise={a}
                turma={t}
                params={criterios}
                impressao
                cabecalho={
                  <header className="border-b border-tinta pb-2">
                    <h1 className="text-xl font-semibold text-tinta">{a.nome}</h1>
                    <p className="text-sm text-tinta-2">
                      {t.turma.nome}
                      {a.aluno.numeroChamada !== null && <> · nº {a.aluno.numeroChamada}</>} · {t.ultimoPeriodo ? `até o ${t.ultimoPeriodo.nome.toLowerCase()}` : ""}
                    </p>
                    {rodape}
                  </header>
                }
              />
            </div>
          ))
        )}
      </main>
    </div>
  );
}
