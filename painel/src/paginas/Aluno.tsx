import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { Link, useParams } from "react-router";

import { RelatorioAluno } from "../componentes/RelatorioAluno";
import { CabecalhoPagina, LinkBotao } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { NaoEncontrado } from "./NaoEncontrado";
import { useTurmaDaRota } from "./Turma";

export function Aluno() {
  const { criterios } = useSessao();
  const atual = useTurmaDaRota();
  const { aluno } = useParams();
  if (!atual) return <NaoEncontrado />;
  const { indice: ti, analise: t } = atual;
  const registro = t.turma.alunos[Number(aluno)];
  const posicao = t.alunos.findIndex((a) => a.aluno === registro);
  const a = t.alunos[posicao];
  if (!registro || !a) return <NaoEncontrado />;

  // Anterior/próximo na ordem alfabética (a mesma das listas).
  const caminho = (i: number) => {
    const alvo = t.alunos[i];
    return alvo ? `/turmas/${ti}/alunos/${t.turma.alunos.indexOf(alvo.aluno)}` : null;
  };
  const anterior = caminho(posicao - 1);
  const proximo = caminho(posicao + 1);

  return (
    <RelatorioAluno
      analise={a}
      turma={t}
      params={criterios}
      cabecalho={
        <CabecalhoPagina
          voltar={
            <Link to={`/turmas/${ti}`} className="inline-flex items-center gap-1 text-marca-700 hover:underline">
              <ChevronLeft className="size-4" aria-hidden /> {t.turma.nome}
            </Link>
          }
          titulo={a.nome}
          subtitulo={
            <>
              {t.turma.nome}
              {a.aluno.numeroChamada !== null && <> · nº {a.aluno.numeroChamada}</>}
              {/* Lido do Mapa de Notas, o estudante tem só um código interno (o relatório não traz matrícula). */}
              {/^\d+$/.test(a.aluno.matricula) && <> · matrícula {a.aluno.matricula}</>}
            </>
          }
          acoes={
            <>
              <nav aria-label="Outros estudantes" className="flex gap-1">
                {anterior ? (
                  <LinkBotao to={anterior} variante="fantasma" icone={ChevronLeft} aria-label="Estudante anterior">
                    Anterior
                  </LinkBotao>
                ) : null}
                {proximo ? (
                  <LinkBotao to={proximo} variante="fantasma" aria-label="Próximo estudante">
                    Próximo <ChevronRight className="size-4" aria-hidden />
                  </LinkBotao>
                ) : null}
              </nav>
              <LinkBotao to={`/turmas/${ti}/imprimir?o=aluno&a=${aluno}`} icone={Printer}>
                Imprimir
              </LinkBotao>
            </>
          }
        />
      }
    />
  );
}
