import 'reflect-metadata';
import { validateOrReject } from 'class-validator';
import {
  toCents,
  centsToAmount,
  hasMoreThanTwoDecimals,
  formatReais,
  MaxTwoDecimals,
} from './money';

class MoneyDto {
  @MaxTwoDecimals()
  amount!: number;
}

describe('money utils', () => {
  describe('toCents', () => {
    it('converte reais em centavos inteiros', () => {
      expect(toCents(75.5)).toBe(7550);
      expect(toCents(0.01)).toBe(1);
      expect(toCents(100)).toBe(10000);
    });

    it('aceita string numérica normalizando para number', () => {
      expect(toCents('75.5')).toBe(7550);
      expect(toCents('0.01')).toBe(1);
    });

    it('rejeita valores com mais de duas casas decimais', () => {
      expect(() => toCents(75.555)).toThrow();
      expect(() => toCents(0.001)).toThrow();
    });

    it('rejeita NaN e infinito', () => {
      expect(() => toCents(Number.NaN)).toThrow();
      expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow();
    });
  });

  describe('centsToAmount', () => {
    it('converte centavos em reais', () => {
      expect(centsToAmount(7550)).toBe(75.5);
      expect(centsToAmount(1)).toBe(0.01);
    });
  });

  describe('hasMoreThanTwoDecimals', () => {
    it('aceita no máximo duas casas sem falso positivo por ponto flutuante', () => {
      expect(hasMoreThanTwoDecimals(0.07)).toBe(false);
      expect(hasMoreThanTwoDecimals(75.5)).toBe(false);
      expect(hasMoreThanTwoDecimals(75.55)).toBe(false);
      expect(hasMoreThanTwoDecimals(75.555)).toBe(true);
    });
  });

  describe('formatReais', () => {
    it('formata com duas casas sem quebrar em string numérica', () => {
      expect(formatReais(75.5)).toBe('75.50');
      expect(formatReais('75.5')).toBe('75.50');
      expect(formatReais('0.01')).toBe('0.01');
      expect(formatReais(100)).toBe('100.00');
    });
  });

  describe('@MaxTwoDecimals', () => {
    const dto = (amount: unknown) => {
      const instance = new MoneyDto();
      instance.amount = amount as number;
      return validateOrReject(instance, { whitelist: true });
    };

    it('aceita valores com até duas casas', async () => {
      await expect(dto(75.5)).resolves.toBeUndefined();
      await expect(dto(0.01)).resolves.toBeUndefined();
    });

    it('rejeita valores com mais de duas casas (sem arredondar)', async () => {
      await expect(dto(75.555)).rejects.toBeDefined();
      await expect(dto(10.001)).rejects.toBeDefined();
    });
  });
});
