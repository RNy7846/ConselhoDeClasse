import { useMemo } from "react";

import { GRUPOS, ROTULO_GRUPO, compararSituacao } from "../analise/turma";
import { TabelaRanking, explicacaoRanking, type ItemRanking } from "../componentes/Ranking";
import { Aviso, CabecalhoPagina, Cartao, Etiqueta } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { nota, pct } from "../lib/formato";

/** Todos os estudantes ativos de todas as turmas, da pior para a melhor situação. */
export function RankingEscola() {
  const { dados, analises, criterios } = useSessao();
  const itens = useMemo<ItemRanking[]>(
    () =>
      analises
        .flatMap((t, indiceTurma) => t.alunos.map((a) => ({ a, t, indiceTurma })))
        .sort((x, y) => compararSituacao(x.a, y.a, criterios) || x.indiceTurma - y.indiceTurma),
    [analises, criterios],
  );
  if (!dados) return null;
  const porGrupo = Object.fromEntries(GRUPOS.map((g) => [g, itens.filter((i) => i.a.grupo === g).length]));

  return (
    <div className="flex flex-col gap-5">
      <CabecalhoPagina
        titulo="Ranking da escola"
        subtitulo={`${itens.length} estudantes de ${analises.length} ${analises.length === 1 ? "turma" : "turmas"}, da pior para a melhor situação`}
        acoes={
          <Etiqueta tom="neutro">
            Critérios: média {nota(criterios.mediaMinima)} · frequência {pct(criterios.frequenciaMinima, 0)}
          </Etiqueta>
        }
      />
      {dados.origem === "exemplo" && (
        <Aviso tom="alerta">
          Estes são <strong>dados fictícios</strong>, gerados para demonstrar o painel. Nenhum estudante real aparece aqui.
        </Aviso>
      )}
      <p className="flex flex-wrap gap-2 text-sm">
        {GRUPOS.map((g) => (
          <Etiqueta key={g} tom="neutro">
            {ROTULO_GRUPO[g]}: <span className="tabular">{porGrupo[g]}</span>
          </Etiqueta>
        ))}
      </p>
      <Cartao titulo="Da pior para a melhor situação" subtitulo={explicacaoRanking()} semPadding>
        <TabelaRanking itens={itens} params={criterios} mostrarTurma legenda="Estudantes da escola, da pior para a melhor situação" />
      </Cartao>
    </div>
  );
}
