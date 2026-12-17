import { SearchX } from "lucide-react";

import { LinkBotao, Vazio } from "../componentes/ui";

export function NaoEncontrado() {
  return (
    <Vazio icone={SearchX} titulo="Página não encontrada" acao={<LinkBotao to="/">Voltar ao início</LinkBotao>}>
      O endereço não existe ou os dados desta aba já foram apagados.
    </Vazio>
  );
}
