import {
  isEmail,
  isUUID,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

/** Tamanho máximo de uma chave PIX; o e-mail é o formato mais longo. */
export const PIX_KEY_MAX_LENGTH = 77;

export const PIX_KEY_MESSAGE =
  'Informe uma chave PIX válida: e-mail, telefone com DDD, CPF, CNPJ ou chave aleatória.';

// DDD seguido de celular (9 dígitos, começa com 9) ou fixo (8 dígitos), com +55 opcional.
const PHONE_RE = /^(\+?55)?[1-9]\d(9\d{8}|[2-5]\d{7})$/;

const CPF_WEIGHTS = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/**
 * Confere os dois dígitos verificadores (módulo 11) de um CPF ou CNPJ só com
 * dígitos. O primeiro dígito usa os pesos sem o primeiro item da lista.
 */
function hasValidCheckDigits(digits: string, weights: number[]): boolean {
  // Sequências como 000.000.000-00 passam no módulo 11 e não são documentos.
  if (/^(\d)\1+$/.test(digits)) return false;
  const checkDigit = (length: number): number => {
    const used = weights.slice(weights.length - length);
    const sum = used.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };
  const base = digits.length - 2;
  return (
    checkDigit(base) === Number(digits[base]) &&
    checkDigit(base + 1) === Number(digits[base + 1])
  );
}

/**
 * Aceita os formatos usuais de chave PIX: e-mail, telefone com DDD, CPF, CNPJ
 * ou chave aleatória (UUID). Pontuação de telefone e documento é ignorada.
 */
export function isPixKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const key = value.trim();
  if (!key || key.length > PIX_KEY_MAX_LENGTH) return false;
  if (key.includes('@')) return isEmail(key);
  if (isUUID(key)) return true;

  const compact = key.replace(/[\s()./-]/g, '');
  if (PHONE_RE.test(compact)) return true;
  if (/^\d{11}$/.test(compact)) {
    return hasValidCheckDigits(compact, CPF_WEIGHTS);
  }
  if (/^\d{14}$/.test(compact)) {
    return hasValidCheckDigits(compact, CNPJ_WEIGHTS);
  }
  return false;
}

/** Decorator class-validator para um campo de chave PIX obrigatório. */
export function IsPixKey(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPixKey',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: unknown) => isPixKey(value),
        defaultMessage: () => PIX_KEY_MESSAGE,
      },
    });
  };
}
