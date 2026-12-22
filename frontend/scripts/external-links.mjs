// Verificador sob demanda de destinos externos (`http://` / `https://`) no dist/.
// NÃO é gate de CI nem do Makefile (rede externa é instável).
// Destinos 403/429/999/5xx/timeout/erro de rede viram "inconclusive" e só
// 404/410 são marcados como "broken".
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { PAGE_PATTERN, fileToUrl, walkFiles } from "./url-walk.mjs";

const ANCHOR_TAG_RE = /<a\b[^>]+>/gi;
const HREF_ATTR_RE = /\bhref=(?:"([^"]*)"|'([^']*)')/i;
const MAX_PARALLEL_HOSTS = 12;

/**
 * Extrai URLs externas `http(s)` únicas de tags `<a>`, sem fragmento (`#...`).
 * Ignora `mailto:`, `tel:`, âncoras e caminhos relativos.
 */
export function extractExternalLinks(html) {
  const seen = new Set();
  for (const match of html.matchAll(ANCHOR_TAG_RE)) {
    const attr = HREF_ATTR_RE.exec(match[0]);
    const raw = (attr?.[1] ?? attr?.[2] ?? "").trim().replaceAll("&amp;", "&");
    if (!/^https?:\/\//i.test(raw)) continue;
    const withoutHash = raw.split("#")[0];
    try {
      const parsed = new URL(withoutHash);
      parsed.hash = "";
      seen.add(parsed.toString());
    } catch {
      // ignora URLs malformadas
    }
  }
  return [...seen];
}

/**
 * Classifica o status HTTP:
 * - 404 / 410 → "broken"
 * - 200..399 → "ok"
 * - demais (403, 429, 999, 5xx, etc.) → "inconclusive"
 */
export function classifyHttpStatus(status) {
  if (status === 404 || status === 410) return "broken";
  if (status >= 200 && status <= 399) return "ok";
  return "inconclusive";
}

async function runWithConcurrency(items, limit, worker) {
  const queue = [...items];
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), queue.length) },
    async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        await worker(next);
      }
    },
  );
  await Promise.all(workers);
}

/**
 * Verifica URLs externas agrupadas por host, respeitando `perHostConcurrency`.
 */
export async function checkExternalLinks({
  urls,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
  perHostConcurrency = 2,
}) {
  const byHost = new Map();
  for (const url of urls) {
    let host;
    try {
      host = new URL(url).host;
    } catch {
      host = "invalid";
    }
    const list = byHost.get(host) ?? [];
    list.push(url);
    byHost.set(host, list);
  }

  const results = [];
  const hostEntries = [...byHost.values()];

  await runWithConcurrency(hostEntries, MAX_PARALLEL_HOSTS, async (hostUrls) => {
    await runWithConcurrency(hostUrls, perHostConcurrency, async (url) => {
      try {
        const response = await fetchImpl(url, {
          method: "GET",
          redirect: "follow",
          headers: { "User-Agent": "codaqui-link-audit/1.0" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        results.push({
          url,
          status: response.status,
          classification: classifyHttpStatus(response.status),
        });
      } catch (err) {
        results.push({
          url,
          status: null,
          classification: "inconclusive",
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        });
      }
    });
  });

  return results.sort((a, b) => a.url.localeCompare(b.url));
}

function collectExternalSources(distDir) {
  const urlSources = new Map();
  for (const file of walkFiles(distDir, PAGE_PATTERN)) {
    const sourceUrl = fileToUrl(file, distDir);
    const html = readFileSync(file, "utf8");
    for (const url of extractExternalLinks(html)) {
      let set = urlSources.get(url);
      if (!set) {
        set = new Set();
        urlSources.set(url, set);
      }
      set.add(sourceUrl);
    }
  }
  return urlSources;
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = process.argv.slice(2);
  const distArg = args[0];
  const jsonFlagIndex = args.indexOf("--json");
  const jsonOut = jsonFlagIndex >= 0 ? args[jsonFlagIndex + 1] : null;

  if (!distArg) {
    console.error("Uso: node scripts/external-links.mjs <distDir> [--json <arquivo>]");
    process.exit(1);
  }
  const distDir = resolve(process.cwd(), distArg);
  if (!existsSync(distDir)) {
    console.error(`✖ external-links: dist não encontrado em ${distDir}.`);
    process.exit(1);
  }

  const sourcesMap = collectExternalSources(distDir);
  const urls = [...sourcesMap.keys()].sort((a, b) => a.localeCompare(b));
  const rawResults = await checkExternalLinks({ urls });
  const results = rawResults.map((entry) => ({
    ...entry,
    host: (() => {
      try {
        return new URL(entry.url).host;
      } catch {
        return "invalid";
      }
    })(),
    sources: [...(sourcesMap.get(entry.url) ?? [])].sort((a, b) => a.localeCompare(b)),
  }));

  const ok = results.filter((r) => r.classification === "ok");
  const broken = results.filter((r) => r.classification === "broken");
  const inconclusive = results.filter((r) => r.classification === "inconclusive");

  const report = {
    distDir,
    generatedAt: new Date().toISOString(),
    totals: {
      total: results.length,
      ok: ok.length,
      broken: broken.length,
      inconclusive: inconclusive.length,
    },
    broken,
    inconclusive,
    ok,
  };

  if (jsonOut) {
    writeFileSync(resolve(process.cwd(), jsonOut), JSON.stringify(report, null, 2), "utf8");
  }

  console.log(
    `external-links: ${results.length} URLs únicas — ok=${ok.length}, broken=${broken.length}, inconclusive=${inconclusive.length}`,
  );
  for (const item of broken) {
    console.error(`  [broken ${item.status}] ${item.url} ← ${item.sources.slice(0, 3).join(", ")}`);
  }
  for (const item of inconclusive) {
    console.log(
      `  [inconclusive ${item.status ?? item.error}] ${item.url} ← ${item.sources.slice(0, 3).join(", ")}`,
    );
  }
  if (broken.length > 0) process.exit(1);
}
