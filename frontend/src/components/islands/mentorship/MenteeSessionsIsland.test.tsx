import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import { jsonResponse } from "../../../test/http-mock";
import MenteeSessionsIsland from "./MenteeSessionsIsland";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock("../../../lib/use-auth", () => ({
  useAuth: () => ({ authFetch: mocks.authFetch }),
}));
vi.mock("./MenteeSessionIsland", () => ({
  default: ({ sessionId, onChange }: { sessionId: string; onChange?: () => void }) => (
    <div>
      <span>Detalhe de {sessionId}</span>
      <button type="button" onClick={onChange}>Atualizar lista</button>
    </div>
  ),
}));

const session = {
  id: "session-1",
  mentor: { name: "Ana", handle: "ana", avatarUrl: "avatar" },
  topicTags: ["DevOps"],
  scheduledAt: "2026-11-16T22:00:00.000Z",
  durationMin: 60,
  timeZone: "America/Sao_Paulo",
  status: "confirmed",
  meetLink: "https://meet.example.test/session",
  rating: null,
  feedback: null,
  cancelReason: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-01T12:00:00.000Z",
};

function listing(data = [session], page = 1, totalPages = 1) {
  return jsonResponse({ data, total: data.length, page, totalPages, limit: 10 });
}

describe("MenteeSessionsIsland", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/membro/mentoria");
    mocks.authFetch.mockReset().mockResolvedValue(listing());
  });

  it("lists upcoming sessions and switches to history", async () => {
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionsIsland />);

    expect(await screen.findByText("Sessão com Ana")).toBeInTheDocument();
    expect(screen.getByText(/16\/11\/2026, 19:00/)).toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions/mine?period=upcoming&page=1&limit=10",
    );

    await user.click(screen.getByRole("button", { name: "Histórico" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions/mine?period=history&page=1&limit=10",
    ));
  });

  it("shows an empty state with a public mentorship CTA", async () => {
    mocks.authFetch.mockResolvedValue(listing([]));
    renderWithMui(<MenteeSessionsIsland />);

    expect(await screen.findByText(/nenhuma mentoria/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Encontrar um mentor" })).toHaveAttribute(
      "href",
      "/participe/mentoria",
    );
  });

  it("offers retry after a listing error", async () => {
    mocks.authFetch
      .mockResolvedValueOnce(jsonResponse({ message: "offline" }, { status: 500 }))
      .mockResolvedValueOnce(listing());
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionsIsland />);

    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(await screen.findByText("Sessão com Ana")).toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledTimes(2);
  });

  it("uses the shared pagination controls", async () => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      const page = new URL(path, "https://codaqui.dev").searchParams.get("page") === "2" ? 2 : 1;
      return listing([session], page, 3);
    });
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionsIsland />);

    await user.click(await screen.findByRole("button", { name: "Próxima página" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions/mine?period=upcoming&page=2&limit=10",
    ));
  });

  it("returns to the first page when a mutation reduces the page range", async () => {
    let mutated = false;
    mocks.authFetch.mockImplementation(async (path: string) => {
      const page = Number(new URL(path, "https://codaqui.dev").searchParams.get("page"));
      if (page === 2 && mutated) {
        return jsonResponse({ data: [], total: 1, page: 2, totalPages: 1, limit: 10 });
      }
      return listing([session], page, page === 1 && !mutated ? 2 : 1);
    });
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionsIsland />);

    await user.click(await screen.findByRole("button", { name: "Próxima página" }));
    await user.click(await screen.findByRole("button", { name: "Ver detalhes" }));
    mutated = true;
    await user.click(screen.getByRole("button", { name: "Atualizar lista" }));
    await user.click(screen.getByRole("button", { name: "Voltar para minhas mentorias" }));

    expect(await screen.findByText("Sessão com Ana")).toBeInTheDocument();
    await waitFor(() => expect(
      mocks.authFetch.mock.calls.filter(([path]) =>
        String(path).endsWith("page=1&limit=10"),
      ).length,
    ).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(/nenhuma mentoria próxima/i)).not.toBeInTheDocument();
  });

  it("selects a session from the query without using a token", async () => {
    window.history.replaceState({}, "", "/membro/mentoria?session=session-1");
    renderWithMui(<MenteeSessionsIsland />);

    expect(await screen.findByText("Detalhe de session-1")).toBeInTheDocument();
    expect(window.location.search).toBe("?session=session-1");
  });

  it("refreshes the current listing after a detail mutation", async () => {
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionsIsland />);

    await user.click(await screen.findByRole("button", { name: "Ver detalhes" }));
    expect(await screen.findByText("Detalhe de session-1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Atualizar lista" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledTimes(2));
  });
});
