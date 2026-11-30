import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { MentorInsights } from "../data/mentors";
import { mentorAttendanceRate } from "./mentor-insights";

function insights(overrides: Partial<MentorInsights>): MentorInsights {
  return { completed: 0, activeMentors: 0, areas: [], noShowRate: 0, ...overrides };
}

describe("mentorAttendanceRate", () => {
  it("returns null when there is no calculation base (empty snapshot)", () => {
    expect(mentorAttendanceRate(insights({}))).toBeNull();
  });

  it("returns null when there are mentors and areas but no finished sessions", () => {
    expect(
      mentorAttendanceRate(
        insights({
          activeMentors: 2,
          areas: [{ area: "DevOps", mentors: 2, completed: 0 }],
        }),
      ),
    ).toBeNull();
  });

  it("returns (1 - noShowRate) * 100 when sessions were completed", () => {
    expect(mentorAttendanceRate(insights({ completed: 73, noShowRate: 0.25 }))).toBe(75);
    expect(mentorAttendanceRate(insights({ completed: 10, noShowRate: 0 }))).toBe(100);
  });

  it("treats no-show-only history as a valid base with 0% attendance", () => {
    expect(mentorAttendanceRate(insights({ completed: 0, noShowRate: 1 }))).toBe(0);
  });
});

// Asserções em nível de fonte sobre a página (padrão de ui-production-review.test.ts):
// arquivos de teste não podem viver em src/pages porque o Astro os trata como rotas.
const pageSource = readFileSync(
  fileURLToPath(new URL("../pages/sobre/insights.astro", import.meta.url)),
  "utf8",
);

describe("Insights — resultados da mentoria", () => {
  it("carrega os agregados públicos de mentoria e a taxa de comparecimento", () => {
    expect(pageSource).toContain('import { loadMentorsIndex } from "../../data/mentors";');
    expect(pageSource).toContain('import { mentorAttendanceRate } from "../../lib/mentor-insights";');
    expect(pageSource).toContain("loadMentorsIndex().insights");
    expect(pageSource).toContain("mentorAttendanceRate(mentorInsights)");
  });

  it("inclui as sessões de mentoria nos números principais", () => {
    expect(pageSource).toContain('label: "Sessões de mentoria"');
    expect(pageSource).toContain(
      'value: mentorInsights.completed > 0 ? mentorInsights.completed.toLocaleString("pt-BR") : "–"',
    );
  });

  it("tem seção dedicada com números reais, sessões por área e CTA para agendar", () => {
    expect(pageSource).toContain('aria-labelledby="mentorship-title"');
    expect(pageSource).toContain('id="mentorship-title"');
    expect(pageSource).toContain('href="/participe/mentoria"');
    expect(pageSource).toContain("mentorInsights.areas.map");
    expect(pageSource).toContain("area.area");
    expect(pageSource).toContain("area.completed");
    expect(pageSource).toContain("mentorInsights.activeMentors");
  });

  it("exibe o comparecimento somente quando há base de cálculo", () => {
    expect(pageSource).toContain("attendanceRate !== null");
  });

  it("leva os resultados da mentoria para a linha do tempo de 2026", () => {
    expect(pageSource).toContain("sessões de mentoria concluídas");
    expect(pageSource).toContain(
      '{ label: "Mentorias", value: mentorInsights.completed.toLocaleString("pt-BR"), icon: "🎓" }',
    );
  });

  it("snapshot vazio não inventa contagens nem taxa", () => {
    expect(pageSource).toContain("mentorInsights.completed > 0");
    expect(pageSource).toContain("Nenhuma área com sessões registradas");
  });
});
