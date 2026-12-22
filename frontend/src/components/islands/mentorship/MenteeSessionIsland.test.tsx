import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import { jsonResponse, useFetchMock } from "../../../test/http-mock";
import MenteeSessionIsland from "./MenteeSessionIsland";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock("../../../lib/use-auth", () => ({
  useAuth: () => ({
    user: { name: "Nome da Conta" },
    authFetch: mocks.authFetch,
  }),
}));

const fetchMock = useFetchMock();
const session = {
  scheduledAt: "2026-11-16T22:00:00.000Z", durationMin: 60, timeZone: "America/Sao_Paulo",
  status: "confirmed", meetLink: "https://meet.example.test/session", menteeName: "Bia",
  menteeEmail: "bia@x.dev", topicTags: ["DevOps"], rating: null, feedback: null, cancelReason: null,
};
const memberSession = {
  id: "session-1",
  scheduledAt: session.scheduledAt,
  durationMin: 60,
  timeZone: "America/Sao_Paulo",
  status: "confirmed",
  meetLink: session.meetLink,
  mentor: { name: "Ana", handle: "ana", avatarUrl: "avatar" },
  topicTags: ["DevOps"],
  rating: null,
  feedback: null,
  cancelReason: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-01T12:00:00.000Z",
};

describe("MenteeSessionIsland", () => {
  beforeEach(() => {
    mocks.authFetch.mockReset();
  });

  it("shows the session date in its time zone and a localized status", async () => {
    fetchMock.current.mockResolvedValue(jsonResponse(session));
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    expect(await screen.findByText("16/11/2026, 19:00 · 60 min · America/Sao_Paulo")).toBeInTheDocument();
    expect(screen.getByText("Status: Confirmada")).toBeInTheDocument();
    expect(screen.queryByText(/2026-11-16T22:00:00.000Z/)).not.toBeInTheDocument();
  });

  it("shows pending link guidance without join or edit controls in token mode", async () => {
    fetchMock.current.mockResolvedValue(jsonResponse({ ...session, meetLink: null }));
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    expect(
      await screen.findByText(/link da videochamada ainda está pendente/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Entrar na sessão" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /salvar link/i }),
    ).not.toBeInTheDocument();
    const calendarLink = screen.getByRole("link", {
      name: "Adicionar ao Google Calendar",
    });
    expect(calendarLink.getAttribute("href")).not.toContain("location=");
  });

  it("shows pending link guidance without join or edit controls in member mode", async () => {
    mocks.authFetch.mockResolvedValue(jsonResponse({ ...memberSession, meetLink: null }));
    renderWithMui(<MenteeSessionIsland mode="member" sessionId="session-1" />);

    expect(
      await screen.findByText(/link da videochamada ainda está pendente/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Entrar na sessão" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/link da videochamada/i),
    ).not.toBeInTheDocument();
    const calendarLink = screen.getByRole("link", {
      name: "Adicionar ao Google Calendar",
    });
    expect(calendarLink.getAttribute("href")).not.toContain("location=");
  });

  it("shows Entrar na sessão without pending notice when meetLink exists", async () => {
    fetchMock.current.mockResolvedValue(jsonResponse(session));
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    expect(
      await screen.findByRole("link", { name: "Entrar na sessão" }),
    ).toHaveAttribute("href", "https://meet.example.test/session");
    expect(
      screen.queryByText(/link da videochamada ainda está pendente/i),
    ).not.toBeInTheDocument();
  });

  it("offers a Google Calendar link with UTC dates when the session is confirmed", async () => {
    fetchMock.current.mockResolvedValue(jsonResponse(session));
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    const link = await screen.findByRole("link", { name: "Adicionar ao Google Calendar" });
    const href = link.getAttribute("href") ?? "";
    expect(href.startsWith("https://calendar.google.com/calendar/render?action=TEMPLATE")).toBe(
      true,
    );
    expect(href).toContain("dates=20261116T220000Z%2F20261116T230000Z");
    expect(href).toContain(
      encodeURIComponent("http://localhost/mentoria/sessao/token-1"),
    );
    expect(href).toContain(
      `location=${encodeURIComponent("https://meet.example.test/session")}`,
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it.each(["requested", "completed", "canceled"] as const)(
    "omits the Google Calendar link when the session is %s",
    async (status) => {
      fetchMock.current.mockResolvedValue(jsonResponse({ ...session, status }));
      renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

      await screen.findByText("Sessão de mentoria");
      expect(
        screen.queryByRole("link", { name: "Adicionar ao Google Calendar" }),
      ).not.toBeInTheDocument();
    },
  );

  it("cancels by token with a reason", async () => {
    fetchMock.current.mockImplementation(async (_url, init?: RequestInit) => jsonResponse(
      init?.method === "POST" ? { ...session, status: "canceled", cancelReason: "Conflito" } : session,
    ));
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    await user.type(await screen.findByLabelText(/^Motivo do cancelamento/), "Conflito");
    await user.click(screen.getByRole("button", { name: "Cancelar sessão" }));

    await waitFor(() => expect(fetchMock.current).toHaveBeenCalledWith(
      expect.stringContaining("/mentorship/sessions/by-token/token-1/cancel"),
      expect.objectContaining({ method: "POST" }),
    ));
    expect(await screen.findByText(/sessão cancelada/i)).toBeInTheDocument();
  });

  it("rates a completed session", async () => {
    fetchMock.current.mockImplementation(async (_url, init?: RequestInit) => jsonResponse(
      init?.method === "POST" ? { ...session, status: "completed", rating: 5 } : { ...session, status: "completed" },
    ));
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionIsland mode="token" token="token-1" />);

    await user.selectOptions(await screen.findByLabelText("Avaliação"), "5");
    await user.type(screen.getByLabelText("Feedback"), "Ótima sessão");
    await user.click(screen.getByRole("button", { name: "Enviar avaliação" }));

    await waitFor(() => expect(fetchMock.current).toHaveBeenCalledWith(
      expect.stringContaining("/mentorship/sessions/token-1/rating"),
      expect.objectContaining({ method: "POST" }),
    ));
    expect(await screen.findByText(/avaliação registrada/i)).toBeInTheDocument();
  });

  it("loads a member session by ID and builds Calendar without a token", async () => {
    mocks.authFetch.mockResolvedValue(jsonResponse(memberSession));
    renderWithMui(<MenteeSessionIsland mode="member" sessionId="session-1" />);

    const link = await screen.findByRole("link", { name: "Adicionar ao Google Calendar" });
    expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/sessions/mine/session-1");
    expect(link.getAttribute("href")).toContain(
      encodeURIComponent("http://localhost/membro/mentoria?session=session-1"),
    );
    const calendarUrl = new URL(link.getAttribute("href") ?? "");
    expect(calendarUrl.searchParams.get("details")).toContain("Nome da Conta");
    expect(link.getAttribute("href")).not.toContain("token-1");
  });

  it("cancels a member session through the scoped route and notifies the list", async () => {
    const onChange = vi.fn();
    mocks.authFetch.mockImplementation(async (_path: string, init?: RequestInit) => jsonResponse(
      init?.method === "POST"
        ? { ...memberSession, status: "canceled", cancelReason: "Conflito" }
        : memberSession,
    ));
    const user = userEvent.setup();
    renderWithMui(
      <MenteeSessionIsland mode="member" sessionId="session-1" onChange={onChange} />,
    );

    await user.type(await screen.findByLabelText(/^Motivo do cancelamento/), "Conflito");
    await user.click(screen.getByRole("button", { name: "Cancelar sessão" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions/mine/session-1/cancel",
      expect.objectContaining({ method: "POST" }),
    ));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("rates a member session through the scoped route", async () => {
    mocks.authFetch.mockImplementation(async (_path: string, init?: RequestInit) => jsonResponse(
      init?.method === "POST"
        ? { ...memberSession, status: "completed", rating: 5 }
        : { ...memberSession, status: "completed" },
    ));
    const user = userEvent.setup();
    renderWithMui(<MenteeSessionIsland mode="member" sessionId="session-1" />);

    await user.type(await screen.findByLabelText("Feedback"), "Ótima sessão");
    await user.click(screen.getByRole("button", { name: "Enviar avaliação" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions/mine/session-1/rating",
      expect.objectContaining({ method: "POST" }),
    ));
  });
});
