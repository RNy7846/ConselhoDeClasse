import { ChevronLeft, Printer } from "lucide-react";
import { Link, useParams } from "react-router";

import { RetratoTurma } from "../componentes/RetratoTurma";
import { CabecalhoPagina, LinkBotao } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { NaoEncontrado } from "./NaoEncontrado";

export function useTurmaDaRota() {
  const { analises } = useSessao();
  const { turma } = useParams();
  const indice = Number(turma);
  const analise = Number.isInteger(indice) ? analises[indice] : undefined;
  return analise ? { indice, analise } : null;
}

export function Turma() {
  const { criterios } = useSessao();
  const atual = useTurmaDaRota();
  if (!atual) return <NaoEncontrado />;
  const { indice, analise: t } = atual;
  return (
    <RetratoTurma
      analise={t}
      indiceTurma={indice}
      params={criterios}
      cabecalho={
        <CabecalhoPagina
          voltar={
            <Link to="/turmas" className="inline-flex items-center gap-1 text-marca-700 hover:underline">
              <ChevronLeft className="size-4" aria-hidden /> Turmas
            </Link>
          }
          titulo={t.turma.nome}
          subtitulo={[t.turma.serie, t.turma.turno, t.turma.curso].filter(Boolean).join(" · ")}
          acoes={
            <>
              <LinkBotao to={`/turmas/${indice}/imprimir?o=retrato`} icone={Printer}>
                Imprimir retrato
              </LinkBotao>
              <LinkBotao to={`/turmas/${indice}/imprimir?o=relatorios`} variante="primario" icone={Printer}>
                Imprimir relatórios dos estudantes
              </LinkBotao>
            </>
          }
        />
      }
    />
  );
}
