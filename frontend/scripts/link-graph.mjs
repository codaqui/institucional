// Gate de links internos quebrados e páginas públicas órfãs.
// Reutiliza `url-walk.mjs` para walk de arquivos, mapeamento arquivo→URL,
// parse de `_redirects` e casamento de rotas dinâmicas Astro.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { TENANT_BY_NAME } from "../tenants.config.mjs";
import { BROKEN_EXCEPTIONS, ORPHAN_EXCEPTIONS } from "./link-graph-exceptions.mjs";
import {
  FEED_PATTERN,
  PAGE_PATTERN,
  collectPageUrls,
  fileToUrl,
  matchesDynamicRoute,
  parseRedirects,
  walkFiles,
} from "./url-walk.mjs";

const ANCHOR_TAG_RE = /<a\b[^>]+>/gi;
const HREF_ATTR_RE = /\bhref=(?:"([^"]*)"|'([^']*)')/i;
const ROBOTS_NOINDEX_RE_A = /<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["'][^"']*\bnoindex\b/i;
const ROBOTS_NOINDEX_RE_B = /<meta\b[^>]*\bcontent=["'][^"']*\bnoindex\b[^>]*\bname=["']robots["']/i;
const DYNAMIC_SEGMENT_RE = /\[[^/]+\]/;
const HANDLE_ROUTE_RE = /^\/@[^/]+$/;

/**
 * Extrai hrefs crus de tags `<a>` que apontam para caminhos internos absolutos
 * (começam com `/` e não com `//`).
 */
export function extractPageHrefs(html) {
  const out = [];
  for (const match of html.matchAll(ANCHOR_TAG_RE)) {
    const attr = HREF_ATTR_RE.exec(match[0]);
    const raw = attr?.[1] ?? attr?.[2];
    if (raw && raw.startsWith("/") && !raw.startsWith("//")) {
      out.push(raw);
    }
  }
  return out;
}

/**
 * Normaliza um href interno (remove query, hash e trailing slash; `/` permanece `/`).
 * Retorna `null` para links externos, mailto, tel, âncoras puras ou protocol-relative.
 */
export function normalizeInternalHref(href) {
  if (typeof href !== "string" || !href.startsWith("/") || href.startsWith("//")) {
    return null;
  }
  const withoutQueryOrHash = href.split(/[?#]/)[0];
  if (!withoutQueryOrHash) return null;
  return withoutQueryOrHash.replace(/\/+$/, "") || "/";
}

function isPageOrFeedPath(normalized) {
  const last = normalized.split("/").at(-1) ?? "";
  return !last.includes(".") || FEED_PATTERN.test(last);
}

function hasNoindexMeta(html) {
  return ROBOTS_NOINDEX_RE_A.test(html) || ROBOTS_NOINDEX_RE_B.test(html);
}

function partitionRoutes(pagesDir) {
  const astroFiles = walkFiles(pagesDir, /\.astro$/);
  const staticRouteUrls = new Set();
  const scopedDynamicRouteFiles = [];
  let hasRootHandleRoute = false;

  for (const file of astroFiles) {
    const rel = relative(pagesDir, file).replaceAll("\\", "/");
    if (rel === "[...handle].astro") {
      hasRootHandleRoute = true;
    } else if (DYNAMIC_SEGMENT_RE.test(rel)) {
      scopedDynamicRouteFiles.push(file);
    } else {
      const clean = rel
        .replace(/\/index\.astro$/, "")
        .replace(/^index\.astro$/, "")
        .replace(/\.astro$/, "");
      staticRouteUrls.add(clean ? `/${clean}` : "/");
    }
  }

  return { staticRouteUrls, scopedDynamicRouteFiles, hasRootHandleRoute };
}

function addSource(map, key, source) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(source);
}

function normalizeRedirectSet(urls) {
  const out = new Set();
  for (const raw of urls) {
    const normalized = normalizeInternalHref(raw);
    if (normalized) out.add(normalized);
  }
  return out;
}

/**
 * Constrói o grafo de links internos e reporta links quebrados e páginas órfãs.
 */
export function buildLinkGraph({
  distDir,
  pagesDir,
  orphanExceptions = ORPHAN_EXCEPTIONS,
  brokenExceptions = BROKEN_EXCEPTIONS,
}) {
  const validPages = collectPageUrls(distDir);
  const redirectsFile = join(distDir, "_redirects");
  const redirects = existsSync(redirectsFile)
    ? parseRedirects(readFileSync(redirectsFile, "utf8"))
    : { rules: [], sources: new Set(), targets: new Set() };
  const exactRedirectSources = new Set();
  const splatRedirectRules = [];
  for (const rule of redirects.rules) {
    if (rule.from.endsWith("/*")) {
      splatRedirectRules.push({
        prefix: rule.from.slice(0, -1),
        to: rule.to,
      });
    } else {
      const normalized = normalizeInternalHref(rule.from);
      if (normalized) exactRedirectSources.add(normalized);
    }
  }
  const redirectTargets = normalizeRedirectSet(redirects.targets);

  const { staticRouteUrls, scopedDynamicRouteFiles, hasRootHandleRoute } =
    partitionRoutes(pagesDir);

  const matchesValidDynamicTarget = (target) =>
    (hasRootHandleRoute && HANDLE_ROUTE_RE.test(target)) ||
    matchesDynamicRoute(target, scopedDynamicRouteFiles, pagesDir);

  const isDynamicUrl = (url) => {
    if (staticRouteUrls.has(url)) return false;
    return matchesValidDynamicTarget(url);
  };

  const matchesSplatRedirect = (target) => {
    for (const rule of splatRedirectRules) {
      if (!target.startsWith(rule.prefix)) continue;
      const splat = target.slice(rule.prefix.length);
      const resolved = rule.to.replaceAll(":splat", splat);
      if (/^https?:\/\//i.test(resolved)) return true;
      const normalized = normalizeInternalHref(resolved);
      if (
        normalized &&
        (validPages.has(normalized) ||
          exactRedirectSources.has(normalized) ||
          matchesValidDynamicTarget(normalized))
      ) {
        return true;
      }
    }
    return false;
  };

  const isValidTarget = (target) =>
    validPages.has(target) ||
    exactRedirectSources.has(target) ||
    redirectTargets.has(target) ||
    matchesValidDynamicTarget(target) ||
    matchesSplatRedirect(target) ||
    brokenExceptions.some((entry) => entry.pattern.test(target));

  const htmlFiles = walkFiles(distDir, PAGE_PATTERN);
  const htmlPageUrls = [];
  const noindexUrls = new Set();
  const inboundMap = new Map();
  const brokenMap = new Map();
  let checkedLinks = 0;

  for (const file of htmlFiles) {
    const sourceUrl = fileToUrl(file, distDir);
    htmlPageUrls.push(sourceUrl);
    const html = readFileSync(file, "utf8");
    if (hasNoindexMeta(html)) {
      noindexUrls.add(sourceUrl);
    }
    for (const rawHref of extractPageHrefs(html)) {
      const target = normalizeInternalHref(rawHref);
      if (!target || !isPageOrFeedPath(target)) continue;
      checkedLinks += 1;
      if (!isValidTarget(target)) {
        addSource(brokenMap, target, sourceUrl);
      }
      if (target !== sourceUrl) {
        addSource(inboundMap, target, sourceUrl);
      }
    }
  }

  const broken = [...brokenMap.entries()]
    .map(([target, sources]) => ({
      target,
      sources: [...sources].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.target.localeCompare(b.target));

  const orphans = htmlPageUrls
    .filter((url) => {
      if (url === "/" || url === "/404") return false;
      if (noindexUrls.has(url)) return false;
      if (isDynamicUrl(url)) return false;
      if (orphanExceptions.some((entry) => entry.pattern.test(url))) return false;
      return !inboundMap.has(url);
    })
    .sort((a, b) => a.localeCompare(b));

  return {
    pages: htmlPageUrls.length,
    checkedLinks,
    broken,
    orphans,
  };
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const distArg = process.argv[2];
  const tenant = process.argv[3] ?? process.env.TENANT ?? "";
  if (!distArg) {
    console.error("Uso: node scripts/link-graph.mjs <distDir> [tenant]");
    process.exit(1);
  }
  const distDir = resolve(process.cwd(), distArg);
  if (!existsSync(distDir)) {
    console.error(
      `✖ link-graph: dist não encontrado em ${distDir}. Rode o build antes do gate.`,
    );
    process.exit(1);
  }
  if (tenant && !TENANT_BY_NAME[tenant]) {
    console.error(`✖ link-graph: tenant desconhecido "${tenant}".`);
    process.exit(1);
  }
  const rootDir = join(import.meta.dirname, "..");
  const pagesDir = tenant
    ? join(rootDir, "src-tenants", tenant, "pages")
    : join(rootDir, "src", "pages");
  const label = tenant || "codaqui";

  const { pages, checkedLinks, broken, orphans } = buildLinkGraph({
    distDir,
    pagesDir,
  });

  if (broken.length > 0 || orphans.length > 0) {
    console.error(
      `✖ link-graph (${label}): ${pages} páginas, ${checkedLinks} links internos verificados, ${broken.length} quebrados, ${orphans.length} órfãs`,
    );
    for (const item of broken) {
      console.error(
        `  [quebrado] ${item.target} ← ${item.sources.slice(0, 5).join(", ")}${item.sources.length > 5 ? ` (+${item.sources.length - 5})` : ""}`,
      );
    }
    for (const url of orphans) {
      console.error(`  [órfã] ${url}`);
    }
    process.exit(1);
  }

  console.log(
    `✔ link-graph (${label}): ${pages} páginas, ${checkedLinks} links internos verificados, 0 quebrados, 0 órfãs`,
  );
}
