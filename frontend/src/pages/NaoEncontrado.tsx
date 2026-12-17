import { Lock, MapPinOff } from "lucide-react";

import { LinkBotao, Vazio } from "../components/ui";

export function NaoEncontrado() {
  return (
    <Vazio
      icone={MapPinOff}
      titulo="Página não encontrada"
      acao={
        <LinkBotao to="/" variante="primario">
          Ir para a visão geral
        </LinkBotao>
      }
    >
      O endereço acessado não existe ou foi movido.
    </Vazio>
  );
}

export function SemPermissao() {
  return (
    <Vazio icone={Lock} titulo="Acesso restrito" acao={<LinkBotao to="/">Voltar</LinkBotao>}>
      Seu perfil não tem permissão para esta área. Fale com a gestão da escola se precisar de acesso.
    </Vazio>
  );
}
