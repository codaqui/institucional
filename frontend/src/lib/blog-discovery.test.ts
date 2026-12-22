import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readSource(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
}

function readTenantSource(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../src-tenants/${path}`, import.meta.url)), "utf8");
}

describe("descoberta de índices do blog", () => {
  it("liga Autores e Etiquetas na listagem do blog do portal", () => {
    for (const page of ["pages/blog/index.astro", "pages/blog/page/[page].astro"]) {
      const source = readSource(page);
      expect(source).toContain('aria-label="Índices do blog"');
      expect(source).toContain('href="/blog/authors"');
      expect(source).toContain('href="/blog/category"');
    }
  });

  it("renderiza nav de índices no CommunityBlogListPage quando indexLinks é informado", () => {
    const component = readSource("components/astro/community/CommunityBlogListPage.astro");
    expect(component).toContain("indexLinks");
    expect(component).toContain('aria-label="Índices do blog"');
  });

  it("passa Arquivo, Autores e Etiquetas nas listagens da T.I. Social do portal e do tenant", () => {
    const portalPages = [
      "pages/comunidades/tisocial/blog/index.astro",
      "pages/comunidades/tisocial/blog/page/[page].astro",
    ];
    for (const page of portalPages) {
      const source = readSource(page);
      expect(source).toContain("indexLinks");
      expect(source).toContain("${basePath}/archive");
      expect(source).toContain("${basePath}/authors");
      expect(source).toContain("${basePath}/tags");
    }
    const tenantPages = [
      "tisocial/pages/blog/index.astro",
      "tisocial/pages/blog/page/[page].astro",
    ];
    for (const page of tenantPages) {
      const source = readTenantSource(page);
      expect(source).toContain("indexLinks");
      expect(source).toContain("${basePath}/archive");
      expect(source).toContain("${basePath}/authors");
      expect(source).toContain("${basePath}/tags");
    }
  });
});
