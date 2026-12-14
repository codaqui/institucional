// Triagem do formato da chave PIX antes do envio. Quem decide é o backend
// (`backend/src/common/pix-key.ts`), que também confere os dígitos de CPF e CNPJ.

/** Tamanho máximo de uma chave PIX; o e-mail é o formato mais longo. */
export const PIX_KEY_MAX_LENGTH = 77;

export const PIX_KEY_HINT =
  "E-mail, telefone com DDD, CPF, CNPJ ou chave aleatória. Só a equipe financeira vê esta chave.";

export const PIX_KEY_ERROR =
  "Informe uma chave PIX válida: e-mail, telefone com DDD, CPF, CNPJ ou chave aleatória.";

// O domínio é lido rótulo a rótulo (sem ponto dentro), então a busca não tem para onde retroceder.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const RANDOM_KEY_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Telefone, CPF ou CNPJ: de 10 a 14 dígitos depois de tirar a pontuação.
const DIGITS_RE = /^\+?\d{10,14}$/;

export function looksLikePixKey(value: string): boolean {
  const key = value.trim();
  if (!key || key.length > PIX_KEY_MAX_LENGTH) return false;
  return (
    EMAIL_RE.test(key) || RANDOM_KEY_RE.test(key) || DIGITS_RE.test(key.replace(/[\s()./-]/g, ""))
  );
}
