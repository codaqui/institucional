import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildLinkGraph, normalizeInternalHref } from "./link-graph.mjs";

const scriptPath = join(import.meta.dirname, "link-graph.mjs");

const tempDirs = [];

function createFixture({ files = {}, pages = [], redirects = "" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "codaqui-link-graph-"));
  tempDirs.push(root);
  const distDir = join(root, "dist");
  const pagesDir = join(root, "pages");
  mkdirSync(distDir, { recursive: true });
  mkdirSync(pagesDir, { recursive: true });

  for (const [rel, content] of Object.entries(files)) {
    const full = join(distDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  for (const rel of pages) {
    const full = join(pagesDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, "---\n---\n", "utf8");
  }
  if (redirects) {
    writeFileSync(join(distDir, "_redirects"), redirects, "utf8");
  }
  return { distDir, pagesDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("buildLinkGraph", () => {
  it("reporta link interno quebrado com as páginas de origem", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": '<a href="/nao-existe">Quebrado</a>',
      },
      pages: ["index.astro"],
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.broken).toEqual([{ target: "/nao-existe", sources: ["/"] }]);
    expect(result.orphans).toEqual([]);
  });

  it("aceita redirects, feeds e rotas dinâmicas como destinos válidos", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": '<a href="/velho">R</a><a href="/rss.xml">F</a><a href="/qualquer/coisa">D</a>',
        "novo/index.html": '<a href="/">Home</a>',
        "rss.xml": "<rss />",
      },
      pages: ["index.astro", "novo/index.astro", "[...slug].astro"],
      redirects: "/velho /novo 301\n",
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.broken).toEqual([]);
  });

  it("marca página pública sem entrada como órfã e respeita exceções documentadas", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": "<main>Home</main>",
        "orfa.html": "<main>Órfã</main>",
      },
      pages: ["index.astro", "orfa.astro"],
    });
    expect(buildLinkGraph({ distDir, pagesDir }).orphans).toEqual(["/orfa"]);
    expect(
      buildLinkGraph({
        distDir,
        pagesDir,
        orphanExceptions: [{ pattern: /^\/orfa$/, reason: "teste" }],
      }).orphans,
    ).toEqual([]);
  });

  it("ignora noindex, 404 e rotas dinâmicas na detecção de órfãs", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": "<main>Home</main>",
        "404.html": "<main>404</main>",
        "privada/index.html": '<meta name="robots" content="noindex"><main>Privada</main>',
        "posts/hello/index.html": "<main>Post</main>",
      },
      pages: ["index.astro", "404.astro", "privada/index.astro", "posts/[...slug].astro"],
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.orphans).toEqual([]);
  });

  it("normaliza query, hash e trailing slash antes de resolver destinos", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": '<a href="/sobre/?x=1#y">Sobre</a><a href="/sobre/">Sobre 2</a>',
        "sobre/index.html": "<main>Sobre</main>",
      },
      pages: ["index.astro", "sobre/index.astro"],
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.broken).toEqual([]);
    expect(result.orphans).toEqual([]);
  });

  it("não conta link da própria página como descoberta", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": "<main>Home</main>",
        "isola/index.html": '<a href="/isola">Self</a>',
      },
      pages: ["index.astro", "isola/index.astro"],
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.orphans).toEqual(["/isola"]);
  });

  it("dá precedência a rotas estáticas e restringe [...handle].astro a /@handle", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html": '<a href="/nao-existe">Bad</a><a href="/@ana">Ana</a>',
        "blog/authors/index.html": "<main>Autores</main>",
        "@ana/index.html": "<main>Perfil</main>",
      },
      pages: [
        "index.astro",
        "blog/[...slug].astro",
        "blog/authors/index.astro",
        "[...handle].astro",
      ],
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.broken).toEqual([{ target: "/nao-existe", sources: ["/"] }]);
    expect(result.orphans).toEqual(["/blog/authors"]);
  });

  it("valida o destino final de regras splat em _redirects", () => {
    const { distDir, pagesDir } = createFixture({
      files: {
        "index.html":
          '<a href="/comunidades/tisocial/apoiar">Ok</a><a href="/comunidades/tisocial/nao-existe">Bad</a>',
        "apoiar/index.html": '<a href="/">Home</a>',
      },
      pages: ["index.astro", "apoiar/index.astro"],
      redirects: "/comunidades/tisocial / 301\n/comunidades/tisocial/* /:splat 301\n",
    });
    const result = buildLinkGraph({ distDir, pagesDir });
    expect(result.broken).toEqual([
      { target: "/comunidades/tisocial/nao-existe", sources: ["/"] },
    ]);
  });
});

describe("normalizeInternalHref", () => {
  it("normaliza múltiplas barras finais, raiz, query/hash e protocol-relative", () => {
    expect(normalizeInternalHref("/sobre///")).toBe("/sobre");
    expect(normalizeInternalHref("/")).toBe("/");
    expect(normalizeInternalHref("/?a=1#top")).toBe("/");
    expect(normalizeInternalHref("///")).toBeNull();
    expect(normalizeInternalHref("//example.com")).toBeNull();
    expect(normalizeInternalHref("/sobre/?a=1#top")).toBe("/sobre");
  });
});

describe("link-graph CLI path containment", () => {
  it("rejeita distDir fora do diretório de trabalho", () => {
    const cwd = mkdtempSync(join(tmpdir(), "codaqui-link-graph-cwd-"));
    tempDirs.push(cwd);

    const res = spawnSync(process.execPath, [scriptPath, "../../etc"], {
      cwd,
      encoding: "utf8",
    });

    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("fora do diretório de trabalho");
  });

  it("rejeita symlink que resolve fora do diretório de trabalho", () => {
    const cwd = mkdtempSync(join(tmpdir(), "codaqui-link-graph-cwd-"));
    const outside = mkdtempSync(join(tmpdir(), "codaqui-link-graph-outside-"));
    tempDirs.push(cwd, outside);
    const linkPath = join(cwd, "dist-link");
    symlinkSync(outside, linkPath);

    const res = spawnSync(process.execPath, [scriptPath, "dist-link"], {
      cwd,
      encoding: "utf8",
    });

    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("fora do diretório de trabalho");
  });
});
