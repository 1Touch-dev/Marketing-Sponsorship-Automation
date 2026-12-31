/** What the sponsor reads when the interest form is refused, instead of one general message for every case. */
export function interestErrorMessage(status: number, retryAfterSeconds?: number | null): string {
  if (status === 429) {
    const wait = retryAfterSeconds && retryAfterSeconds > 0 ? ` Aguarde cerca de ${Math.ceil(retryAfterSeconds)} segundos` : " Aguarde um minuto";
    return `Muitas tentativas seguidas.${wait} e tente novamente.`;
  }
  if (status === 400) return "Confira o nome e o e-mail informados (por exemplo nome@empresa.com.br) e tente novamente.";
  if (status === 404) return "Este link não está mais disponível. Fale com o clube para receber um novo.";
  return "Não foi possível enviar. Tente novamente em instantes.";
}

/** A browser accepts "abc@def"; a real address needs a dot in the domain. */
export const looksLikeEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
