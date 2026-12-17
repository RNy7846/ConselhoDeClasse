"""Erros do coletor.

Toda mensagem é amigável e segura para exibir ao usuário: nunca inclui credenciais,
cookies ou trechos de resposta do portal.
"""

from __future__ import annotations


class ErroColetor(Exception):
    mensagem_padrao = "Falha na coleta de dados do SIGE."

    def __init__(self, mensagem: str | None = None) -> None:
        super().__init__(mensagem or self.mensagem_padrao)

    @property
    def mensagem(self) -> str:
        return str(self)


class ErroConfiguracaoColetor(ErroColetor):
    mensagem_padrao = "O coletor do SIGE não está configurado corretamente."


class ErroAutenticacaoSige(ErroColetor):
    mensagem_padrao = "Usuário ou senha do SIGE inválidos."


class CaptchaDetectadoError(ErroAutenticacaoSige):
    mensagem_padrao = (
        "O SIGE exigiu uma verificação CAPTCHA. Acesse o portal manualmente uma vez, "
        "aguarde alguns minutos e tente sincronizar novamente."
    )


class SessaoExpiradaError(ErroColetor):
    mensagem_padrao = "A sessão do SIGE expirou durante a coleta. Inicie a sincronização novamente."


class ErroComunicacaoSige(ErroColetor):
    mensagem_padrao = "Não foi possível comunicar com o SIGE (rede instável ou portal fora do ar)."


class ErroTransitorio(ErroComunicacaoSige):
    """Falha temporária (timeout, HTTP 429/5xx): elegível para nova tentativa."""


class ColetaCanceladaError(ErroColetor):
    mensagem_padrao = "Sincronização cancelada."


class CredenciaisDescartadasError(ErroColetor):
    mensagem_padrao = "As credenciais do SIGE já foram descartadas da memória."
