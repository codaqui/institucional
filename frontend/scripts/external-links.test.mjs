import { describe, expect, it } from "vitest";
import {
  checkExternalLinks,
  classifyHttpStatus,
  extractExternalLinks,
} from "./external-links.mjs";

describe("external-links", () => {
  it("extrai destinos externos únicos ignorando mailto, tel e âncoras", () => {
    const html = `
      <a href="https://a.com/x#y">1</a>
      <a href="https://a.com/x">2</a>
      <a href="https://a.com/search?a=1&amp;b=2">3</a>
      <a href="mailto:a@b.com">mail</a>
      <a href="tel:+5511999999999">tel</a>
      <a href="/interno">int</a>
      <a href="#ancora">hash</a>
    `;
    expect(extractExternalLinks(html)).toEqual([
      "https://a.com/x",
      "https://a.com/search?a=1&b=2",
    ]);
  });

  it.each([
    [200, "ok"],
    [204, "ok"],
    [301, "ok"],
    [302, "ok"],
    [404, "broken"],
    [410, "broken"],
    [403, "inconclusive"],
    [429, "inconclusive"],
    [999, "inconclusive"],
    [500, "inconclusive"],
    [503, "inconclusive"],
  ])(
    "classifica %i como %s",
    (status, expected) => {
      expect(classifyHttpStatus(status)).toBe(expected);
    },
  );

  it("limita a concorrência por host", async () => {
    const urls = [
      "https://slow.example/1",
      "https://slow.example/2",
      "https://slow.example/3",
      "https://slow.example/4",
      "https://slow.example/5",
      "https://other.example/1",
      "https://other.example/2",
    ];
    const active = new Map();
    const maxObserved = new Map();

    const fetchImpl = async (url) => {
      const host = new URL(url).host;
      const now = (active.get(host) ?? 0) + 1;
      active.set(host, now);
      maxObserved.set(host, Math.max(maxObserved.get(host) ?? 0, now));
      await new Promise((resolve) => setTimeout(resolve, 10));
      active.set(host, (active.get(host) ?? 1) - 1);
      return { status: 200 };
    };

    const results = await checkExternalLinks({
      urls,
      fetchImpl,
      perHostConcurrency: 2,
    });
    expect(results).toHaveLength(urls.length);
    expect(maxObserved.get("slow.example")).toBeLessThanOrEqual(2);
    expect(maxObserved.get("other.example")).toBeLessThanOrEqual(2);
  });

  it("trata timeout e erro de rede como inconclusivos", async () => {
    const fetchImpl = async (url) => {
      if (url.includes("timeout")) {
        const err = new Error("aborted");
        err.name = "AbortError";
        throw err;
      }
      throw new TypeError("fetch failed");
    };

    const results = await checkExternalLinks({
      urls: ["https://a.example/timeout", "https://b.example/network"],
      fetchImpl,
    });
    expect(results).toEqual([
      expect.objectContaining({
        url: "https://a.example/timeout",
        status: null,
        classification: "inconclusive",
      }),
      expect.objectContaining({
        url: "https://b.example/network",
        status: null,
        classification: "inconclusive",
      }),
    ]);
  });
});
