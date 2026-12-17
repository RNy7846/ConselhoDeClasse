import { ShieldAlert } from "lucide-react";

/**
 * Mostrada no lugar do painel quando ele é aberto dentro de outra página (iframe). Um site falso
 * poderia emoldurar o painel e sobrepor botões invisíveis ao formulário de login ("clickjacking").
 * Sem o roteador nem a sessão: nada do painel funciona emoldurado.
 */
export function EmMoldura() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-3 p-6 text-center">
      <ShieldAlert className="size-10 text-critico" aria-hidden />
      <h1 className="text-lg font-semibold text-tinta">O Painel Pedagógico não abre dentro de outra página</h1>
      <p className="text-sm text-tinta-2">
        Por segurança, o painel só funciona aberto diretamente no navegador. Digite o endereço do painel na barra de endereços. Se você
        chegou aqui por um link de outro site, desconfie: ele pode estar tentando capturar a sua senha do SIGE.
      </p>
    </main>
  );
}
