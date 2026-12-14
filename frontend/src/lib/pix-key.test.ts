import { describe, expect, it } from "vitest";
import { looksLikePixKey } from "./pix-key";

// Chaves fictícias: documentos de exemplo e domínio reservado.
describe("looksLikePixKey", () => {
  it.each([
    "maria@exemplo.example",
    "(11) 90000-0000",
    "+55 11 90000-0000",
    "111.444.777-35",
    "11.222.333/0001-81",
    "123e4567-e89b-42d3-a456-426614174000",
    "  maria@exemplo.example  ",
    "maria@contas.exemplo.example",
  ])("deixa passar %j", (key) => {
    expect(looksLikePixKey(key)).toBe(true);
  });

  it.each(["", "   ", "minha chave", "maria@", "maria@exemplo", "maria@exemplo..example", "maria@.example", "maria@exemplo.", "90000-0000", "123e4567-e89b", `${"a".repeat(70)}@exemplo.example`])(
    "barra %j",
    (key) => {
      expect(looksLikePixKey(key)).toBe(false);
    },
  );
});
