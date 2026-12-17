"""Geração dos documentos exportados: PDF (ReportLab), Excel (openpyxl) e CSV.

Os geradores são funções puras: recebem os mesmos modelos que a API entrega às telas
(painel da turma, ficha do aluno, lista de encaminhamentos), de modo que o documento mostra
exatamente o que a equipe viu, e devolvem `bytes`. Escopo, auditoria LGPD e cabeçalhos HTTP
ficam na rota (`app/api/routes/exportacoes.py`).
"""
