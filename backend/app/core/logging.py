"""Configuração de logging com mascaramento de dados sensíveis.

Defesa em profundidade: mesmo que algum trecho de código registre por engano um par
`senha=...`/`token=...`, o filtro substitui o valor por `***` antes da escrita.
"""

from __future__ import annotations

import logging
import re

_CHAVES_SENSIVEIS = (
    r"senha|password|passwd|pwd|secret|token|access_token|refresh_token|"
    r"authorization|cookie|set-cookie|jsessionid|sessionid|credenciais?"
)

# chave=valor, chave: valor, "chave": "valor"
_PADRAO_PAR = re.compile(
    rf"""(?ix)
    (["']?\b(?:{_CHAVES_SENSIVEIS})\b["']?)   # chave
    (\s*[:=]\s*)                              # separador
    (?:"[^"]*"|'[^']*'|Bearer\s+\S+|[^\s,;&}}]+)  # valor
    """
)


def mascarar_dados_sensiveis(texto: str) -> str:
    return _PADRAO_PAR.sub(lambda m: f"{m.group(1)}{m.group(2)}***", texto)


class FiltroDadosSensiveis(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            mensagem = record.getMessage()
        except Exception:
            return True
        mascarada = mascarar_dados_sensiveis(mensagem)
        if mascarada != mensagem:
            record.msg = mascarada
            record.args = None
        # Tracebacks também passam pelo mascaramento (o Formatter reutiliza exc_text).
        if record.exc_info and not record.exc_text:
            record.exc_text = logging.Formatter().formatException(record.exc_info)
        if record.exc_text:
            record.exc_text = mascarar_dados_sensiveis(record.exc_text)
        return True


def configurar_logging(nivel: str = "INFO") -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)-8s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S")
    )
    handler.addFilter(FiltroDadosSensiveis())
    raiz = logging.getLogger()
    raiz.handlers[:] = [handler]
    raiz.setLevel(nivel.upper())
