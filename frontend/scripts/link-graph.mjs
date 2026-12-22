// Gate de links internos quebrados e páginas públicas órfãs.
// Reutiliza `url-walk.mjs` para walk de arquivos, mapeamento arquivo→URL,
// parse de `_redirects` e casamento de rotas dinâmicas Astro.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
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
const DYNAMIC_SEGMENT_RE = /\[[^/[\]]+\]/;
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
  let end = withoutQueryOrHash.length;
  while (end > 0 && withoutQueryOrHash[end - 1] === "/") {
    end -= 1;
  }
  return end === 0 ? "/" : withoutQueryOrHash.slice(0, end);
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

function loadRedirectRules(distDir) {
  const safeDistDir = resolve(distDir);
  const distPrefix = safeDistDir.endsWith(sep) ? safeDistDir : `${safeDistDir}${sep}`;
  const redirectsFile = resolve(safeDistDir, "_redirects");
  if (!redirectsFile.startsWith(distPrefix) || !existsSync(redirectsFile)) {
    return {
      exactRedirectSources: new Set(),
      splatRedirectRules: [],
      redirectTargets: new Set(),
    };
  }
  const redirects = parseRedirects(readFileSync(redirectsFile, "utf8"));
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
  return {
    exactRedirectSources,
    splatRedirectRules,
    redirectTargets: normalizeRedirectSet(redirects.targets),
  };
}

function matchesSplatRedirect(target, splatRedirectRules, isDirectValidTarget) {
  for (const rule of splatRedirectRules) {
    if (!target.startsWith(rule.prefix)) continue;
    const splat = target.slice(rule.prefix.length);
    const resolved = rule.to.replaceAll(":splat", splat);
    if (/^https?:\/\//i.test(resolved)) return true;
    const normalized = normalizeInternalHref(resolved);
    if (normalized && isDirectValidTarget(normalized)) {
      return true;
    }
  }
  return false;
}

function recordPageLinks(html, sourceUrl, isValidTarget, { brokenMap, inboundMap }) {
  let checked = 0;
  for (const rawHref of extractPageHrefs(html)) {
    const target = normalizeInternalHref(rawHref);
    if (!target || !isPageOrFeedPath(target)) continue;
    checked += 1;
    if (!isValidTarget(target)) {
      addSource(brokenMap, target, sourceUrl);
    }
    if (target !== sourceUrl) {
      addSource(inboundMap, target, sourceUrl);
    }
  }
  return checked;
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
  const { exactRedirectSources, splatRedirectRules, redirectTargets } =
    loadRedirectRules(distDir);

  const { staticRouteUrls, scopedDynamicRouteFiles, hasRootHandleRoute } =
    partitionRoutes(pagesDir);

  const matchesValidDynamicTarget = (target) =>
    (hasRootHandleRoute && HANDLE_ROUTE_RE.test(target)) ||
    matchesDynamicRoute(target, scopedDynamicRouteFiles, pagesDir);

  const isDynamicUrl = (url) =>
    !staticRouteUrls.has(url) && matchesValidDynamicTarget(url);

  const isDirectValidTarget = (target) =>
    validPages.has(target) ||
    exactRedirectSources.has(target) ||
    matchesValidDynamicTarget(target);

  const isValidTarget = (target) =>
    isDirectValidTarget(target) ||
    redirectTargets.has(target) ||
    matchesSplatRedirect(target, splatRedirectRules, isDirectValidTarget) ||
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
    checkedLinks += recordPageLinks(html, sourceUrl, isValidTarget, {
      brokenMap,
      inboundMap,
    });
  }

  const broken = [...brokenMap.entries()]
    .map(([target, sources]) => ({
      target,
      sources: [...sources].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.target.localeCompare(b.target));

  const orphans = htmlPageUrls
    .filter(
      (url) =>
        url !== "/" &&
        url !== "/404" &&
        !noindexUrls.has(url) &&
        !isDynamicUrl(url) &&
        !orphanExceptions.some((entry) => entry.pattern.test(url)) &&
        !inboundMap.has(url),
    )
    .sort((a, b) => a.localeCompare(b));

  return {
    pages: htmlPageUrls.length,
    checkedLinks,
    broken,
    orphans,
  };
}

function resolveCliDistDir(distArg, rootDir) {
  const realRoot = realpathSync(rootDir);
  const allowedDistDir = resolve(realRoot, "dist");
  const candidateDistDir = resolve(realpathSync(process.cwd()), distArg);
  if (candidateDistDir !== allowedDistDir) {
    throw new Error(
      `distDir fora do diretório permitido (${allowedDistDir}).`,
    );
  }
  if (!existsSync(allowedDistDir)) {
    throw new Error(
      `dist não encontrado em ${allowedDistDir}. Rode o build antes do gate.`,
    );
  }
  if (realpathSync(allowedDistDir) !== allowedDistDir) {
    throw new Error(
      `distDir resolve fora do diretório permitido (${realRoot}).`,
    );
  }
  return allowedDistDir;
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const distArg = process.argv[2];
  const rawTenant = process.argv[3] ?? process.env.TENANT ?? "";
  if (!distArg) {
    console.error("Uso: node scripts/link-graph.mjs <distDir> [tenant]");
    process.exit(1);
  }
  if (rawTenant && !Object.hasOwn(TENANT_BY_NAME, rawTenant)) {
    console.error(`✖ link-graph: tenant desconhecido "${rawTenant}".`);
    process.exit(1);
  }
  const tenant = rawTenant ? TENANT_BY_NAME[rawTenant].tenant : "";
  const rootDir = resolve(import.meta.dirname, "..");
  let distDir;
  try {
    distDir = resolveCliDistDir(distArg, rootDir);
  } catch (err) {
    console.error(`✖ link-graph: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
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
      const sample = item.sources.slice(0, 5).join(", ");
      const overflow = item.sources.length > 5 ? ` (+${item.sources.length - 5})` : "";
      console.error(`  [quebrado] ${item.target} ← ${sample}${overflow}`);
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
