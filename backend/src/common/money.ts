import { BadRequestException } from '@nestjs/common';
import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * Utilitários de dinheiro em centavos.
 *
 * Valores monetários cruzam o backend como `numeric(10,2)` (string vinda do
 * driver pg) ou `number` de DTOs. Toda comparação/cálculo financeiro deve
 * passar por centavos inteiros (`toCents`) para evitar flutuação de ponto
 * flutuante e `toFixed` aplicado a string numérica.
 */

/** Verifica se o valor tem mais de duas casas decimais. */
export function hasMoreThanTwoDecimals(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  // Tolerância de ponto flutuante: 0.07 * 100 === 7.000000000000001
  return Math.abs(value * 100 - Math.round(value * 100)) > 1e-9;
}

/**
 * Converte reais (number ou string numérica) em centavos inteiros.
 * Rejeita valores com mais de duas casas decimais em vez de arredondar.
 */
export function toCents(value: number | string): number {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(numeric)) {
    throw new BadRequestException('Valor monetário inválido.');
  }
  if (hasMoreThanTwoDecimals(numeric)) {
    throw new BadRequestException(
      'Valor monetário deve ter no máximo duas casas decimais.',
    );
  }
  return Math.round(numeric * 100);
}

/** Converte centavos inteiros em reais (number). */
export function centsToAmount(cents: number): number {
  return cents / 100;
}

/**
 * Formata reais com exatamente duas casas decimais ("75.5" → "75.50").
 * Normaliza string numérica antes de formatar — nunca `toFixed` em string.
 */
export function formatReais(value: number | string): string {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(numeric)) {
    throw new BadRequestException('Valor monetário inválido.');
  }
  return numeric.toFixed(2);
}

/**
 * Decorator class-validator: rejeita (sem arredondar) valores com mais de
 * duas casas decimais. Combine com `@IsNumber()` e `@Min(0.01)`.
 */
export function MaxTwoDecimals(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'maxTwoDecimals',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: unknown) =>
          typeof value === 'number' && !hasMoreThanTwoDecimals(value),
        defaultMessage: () =>
          '$property deve ter no máximo duas casas decimais.',
      },
    });
  };
}
