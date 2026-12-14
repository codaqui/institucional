import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/lib/contrast.ts";

const dist = new URL("../dist/", import.meta.url).pathname;
const read = (path) => readFileSync(join(dist, path), "utf8");
const hasBuild =
  existsSync(join(dist, "index.html")) && existsSync(join(dist, "_astro"));
const css = hasBuild
  ? readdirSync(join(dist, "_astro"))
      .filter((name) => name.endsWith(".css"))
      .map((name) => read(join("_astro", name)))
      .join("\n")
  : "";

const homeHtml = hasBuild ? read("index.html") : "";
const canonicalHref = homeHtml.match(
  /<link rel="canonical" href="([^"]+)"/,
)?.[1];
const isTisocialBuild =
  canonicalHref !== undefined &&
  new URL(canonicalHref).hostname === "tisocial.org.br";
const itTisocial = isTisocialBuild ? it : it.skip;

describe("contraste do build TENANT=tisocial", () => {
  itTisocial("usa texto escuro de fallback e contrast-color no hero da home", () => {
    const html = read("index.html");

    expect(html).toContain('class="cq-hero"');
    expect(html).not.toContain('class="cq-hero text-white"');
    expect(html + css).toMatch(/\.cq-hero[^{}]*\{[^{}]*color:var\(--cq-text-primary\)/);
    expect(html + css).toContain("contrast-color(var(--community-primary))");
    expect(html + css).toContain("contrast-color(var(--community-primary-dark))");
    expect(contrastRatio("#3A2F39", "#8DC044")).toBeGreaterThanOrEqual(4.5);
  });

  itTisocial("mantém o chip da home com contraste próprio", () => {
    const html = read("index.html");

    expect(html).toContain("bg-black/40 px-3 py-1.5 text-sm font-semibold text-white");
    expect(contrastRatio("#FFFFFF", "#557329")).toBeGreaterThanOrEqual(4.5);
  });

  itTisocial("faz o título do blog herdar a cor em vez de forçar branco", () => {
    const html = read("blog/index.html");

    expect(html).toContain("text-text-primary");
    expect(html).toContain("text-current");
    expect(html + css).toMatch(/\.cq-community-hero[^{}]*\{[^{}]*color:var\(--cq-text-primary\)/);
    expect(html + css).toContain("contrast-color(var(--community-primary))");
    expect(html + css).toContain("contrast-color(var(--community-primary-dark))");
  });
});
