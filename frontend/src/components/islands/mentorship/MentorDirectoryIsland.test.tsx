import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import { jsonResponse } from "../../../test/http-mock";
import MentorDirectoryIsland from "./MentorDirectoryIsland";

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  login: vi.fn(),
}));
const authState = vi.hoisted(() => ({
  ready: true,
  user: null as null | {
    sub: string;
    githubId: string;
    handle: string;
    name: string;
    email: string;
    avatarUrl: string;
    roles: string[];
  },
}));

vi.mock("../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: authState.ready,
    isLoggedIn: authState.user !== null,
    isAdmin: false,
    user: authState.user,
    login: mocks.login,
    authFetch: mocks.authFetch,
  }),
}));

vi.mock("../ui/TurnstileField", () => ({
  default: ({ onTokenChange, action, resetKey }: {
    onTokenChange: (token: string) => void;
    action: string;
    resetKey: number;
  }) => {
    useEffect(() => {
      onTokenChange(resetKey > 0 ? "" : "turnstile-token");
    }, [onTokenChange, resetKey]);
    return (
      <div data-testid="turnstile" data-action={action} data-reset-key={resetKey}>
        Verificação de segurança
      </div>
    );
  },
}));

const mentor = {
  id: "mentor-1",
  handle: "ana",
  name: "Ana",
  avatarUrl: "avatar",
  areas: ["DevOps"],
  focus: "Carreira",
  availability: [
    {
      weekday: 1,
      startTime: "19:00",
      endTime: "20:00",
      timeZone: "America/Sao_Paulo",
    },
  ],
};
const slot = {
  scheduledAt: "2026-11-16T19:00",
  durationMin: 60,
  timeZone: "America/Sao_Paulo",
};
const member = {
  sub: "member-1",
  githubId: "1",
  handle: "participante",
  name: "Nome da Conta",
  email: "conta@example.test",
  avatarUrl: "avatar",
  roles: ["membro"],
};

async function chooseSlot(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Ver horários de Ana" }));
  await user.click(
    await screen.findByRole("button", { name: "Agendar 16/11/2026, 19:00" }),
  );
}

describe("MentorDirectoryIsland", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/participe/mentoria");
    authState.ready = true;
    authState.user = null;
    mocks.login.mockReset();
    mocks.authFetch
      .mockReset()
      .mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.startsWith("/mentorship/availability")) {
          return jsonResponse([slot]);
        }
        if (path === "/mentorship/sessions" && init?.method === "POST") {
          return jsonResponse(
            { id: "session-1", token: "token-1", status: "requested" },
            { status: 201 },
          );
        }
        return jsonResponse({ message: "not found" }, { status: 404 });
      });
  });

  it("distinguishes a mentor without weekly rules from unavailable slots", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockResolvedValue(jsonResponse([]));
    renderWithMui(
      <MentorDirectoryIsland mentors={[{ ...mentor, availability: [] }]} />,
    );

    expect(screen.getByText("Disponibilidade não cadastrada")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ver horários de Ana" }));
    expect(
      await screen.findByText(
        "O mentor ainda não cadastrou disponibilidade semanal. Não há horários para solicitar.",
      ),
    ).toBeInTheDocument();
  });

  it("keeps the four-week message when rules exist but no slot is free", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockResolvedValue(jsonResponse([]));
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await user.click(screen.getByRole("button", { name: "Ver horários de Ana" }));
    expect(
      await screen.findByText("Nenhum horário disponível nas próximas quatro semanas."),
    ).toBeInTheDocument();
  });

  it("waits for auth readiness before choosing between account and guest", async () => {
    authState.ready = false;
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);

    expect(await screen.findByLabelText("Carregando conta")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Entrar com GitHub e continuar" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Nome/)).not.toBeInTheDocument();
  });

  it("offers login after slot selection with a return URL free of personal data", async () => {
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Entrar com GitHub e continuar" }));

    expect(mocks.login).toHaveBeenCalledWith({
      returnTo: "/participe/mentoria?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=60",
    });
    const returnTo = String(mocks.login.mock.calls[0][0].returnTo);
    expect(returnTo).not.toMatch(/email|name|topics|consent|token/i);
    expect(screen.getByRole("button", { name: "Continuar sem conta" })).toBeInTheDocument();
  });

  it("books as guest with consent, Turnstile and a visible copyable token link", async () => {
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Continuar sem conta" }));
    expect(screen.getByTestId("turnstile")).toHaveAttribute("data-action", "mentorship_request");
    await user.type(screen.getByLabelText(/^Nome/), "Ana");
    await user.type(screen.getByLabelText(/^E-mail/), "ana@x.dev");
    await user.type(screen.getByLabelText(/^Temas/), "DevOps");
    await user.click(screen.getByRole("checkbox", { name: /contato transacional/i }));
    await user.click(screen.getByRole("button", { name: "Solicitar sessão" }));

    await waitFor(() =>
      expect(mocks.authFetch).toHaveBeenCalledWith(
        "/mentorship/sessions",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const body = JSON.parse(String(
      mocks.authFetch.mock.calls.find(([path]) => path === "/mentorship/sessions")?.[1]?.body,
    ));
    expect(body).toMatchObject({
      mentorId: "mentor-1",
      menteeName: "Ana",
      menteeEmail: "ana@x.dev",
      topicTags: ["DevOps"],
      turnstileToken: "turnstile-token",
    });
    expect(body.guestConsentAt).toEqual(expect.any(String));
    expect(await screen.findByText(/sessão solicitada/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Acompanhar sessão" })).toHaveAttribute(
      "href",
      "/mentoria/sessao/token-1",
    );
    await user.click(screen.getByRole("button", { name: "Copiar link" }));
    await waitFor(async () => {
      expect(await window.navigator.clipboard.readText()).toContain("/mentoria/sessao/token-1");
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Link copiado");
  });

  it("resets a refused Turnstile token and preserves login and form data", async () => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/mentorship/availability")) return jsonResponse([slot]);
      if (path === "/mentorship/sessions" && init?.method === "POST") {
        return jsonResponse({ message: "Verificação Turnstile recusada." }, { status: 403 });
      }
      return jsonResponse({ message: "not found" }, { status: 404 });
    });
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Continuar sem conta" }));
    await user.type(screen.getByLabelText(/^Nome/), "Convidado Persistido");
    await user.type(screen.getByLabelText(/^E-mail/), "persistido@example.test");
    await user.type(screen.getByLabelText(/^Temas/), "DevOps");
    await user.click(screen.getByRole("checkbox", { name: /contato transacional/i }));
    await user.click(screen.getByRole("button", { name: "Solicitar sessão" }));

    expect(await screen.findByText("Verificação Turnstile recusada.")).toBeInTheDocument();
    expect(screen.getByTestId("turnstile")).toHaveAttribute("data-reset-key", "1");
    await user.click(screen.getByRole("button", { name: "Entrar com GitHub" }));
    expect(mocks.login).toHaveBeenCalledWith({
      returnTo: "/participe/mentoria?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=60",
    });
    expect(screen.getByLabelText(/^Nome/)).toHaveValue("Convidado Persistido");
    expect(screen.getByLabelText(/^E-mail/)).toHaveValue("persistido@example.test");
    expect(screen.getByLabelText(/^Temas/)).toHaveValue("DevOps");
  });

  it("prefills editable account fields and skips guest consent and Turnstile", async () => {
    authState.user = member;
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);
    const name = await screen.findByLabelText(/^Nome/);
    const email = screen.getByLabelText(/^E-mail/);
    expect(name).toHaveValue("Nome da Conta");
    expect(email).toHaveValue("conta@example.test");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("turnstile")).not.toBeInTheDocument();

    await user.clear(name);
    await user.type(name, "Nome Editado");
    await user.type(screen.getByLabelText(/^Temas/), "DevOps");
    await user.click(screen.getByRole("button", { name: "Solicitar sessão" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/mentorship/sessions",
      expect.objectContaining({ method: "POST" }),
    ));
    const body = JSON.parse(String(
      mocks.authFetch.mock.calls.find(([path]) => path === "/mentorship/sessions")?.[1]?.body,
    ));
    expect(body).toMatchObject({ menteeName: "Nome Editado", menteeEmail: "conta@example.test" });
    expect(body).not.toHaveProperty("guestConsentAt");
    expect(body).not.toHaveProperty("turnstileToken");
    expect(await screen.findByRole("link", { name: "Abrir sessão" })).toHaveAttribute(
      "href",
      "/membro/mentoria?session=session-1",
    );
  });

  it("restores a returned OAuth slot only after matching the fresh availability", async () => {
    authState.user = member;
    window.history.replaceState(
      {},
      "",
      "/participe/mentoria?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=60",
    );
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    expect(await screen.findByRole("heading", { name: "Solicitar mentoria" })).toBeInTheDocument();
    expect(screen.getByText("16/11/2026, 19:00 (America/Sao_Paulo)")).toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
    expect(mocks.authFetch).not.toHaveBeenCalledWith(
      "/mentorship/sessions",
      expect.anything(),
    );
  });

  it.each([
    ["occupied slot", "2026-11-16T20%3A00"],
    ["adulterated duration", "2026-11-16T19%3A00"],
  ])("requires a new choice after an %s", async (_label, returnedSlot) => {
    authState.user = member;
    window.history.replaceState(
      {},
      "",
      `/participe/mentoria?mentor=mentor-1&slot=${returnedSlot}&duration=${_label === "adulterated duration" ? "500" : "60"}`,
    );
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    expect(
      await screen.findByRole("button", { name: "Agendar 16/11/2026, 19:00" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Solicitar mentoria" })).not.toBeInTheDocument();
  });

  it("preserves fields and reloads availability after a slot conflict", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/mentorship/availability")) return jsonResponse([slot]);
      if (path === "/mentorship/sessions" && init?.method === "POST") {
        return jsonResponse({ message: "Horário ocupado" }, { status: 409 });
      }
      return jsonResponse({ message: "not found" }, { status: 404 });
    });
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Continuar sem conta" }));
    await user.type(screen.getByLabelText(/^Nome/), "Nome Persistido");
    await user.type(screen.getByLabelText(/^E-mail/), "persistido@example.test");
    await user.type(screen.getByLabelText(/^Temas/), "DevOps, Carreira");
    await user.click(screen.getByRole("checkbox", { name: /contato transacional/i }));
    await user.click(screen.getByRole("button", { name: "Solicitar sessão" }));

    expect(await screen.findByText(/horário.*não está mais disponível/i)).toBeInTheDocument();
    await waitFor(() => expect(
      mocks.authFetch.mock.calls.filter(([path]) => String(path).startsWith("/mentorship/availability")),
    ).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Agendar 16/11/2026, 19:00" }));
    await user.click(screen.getByRole("button", { name: "Continuar sem conta" }));
    expect(screen.getByLabelText(/^Nome/)).toHaveValue("Nome Persistido");
    expect(screen.getByLabelText(/^E-mail/)).toHaveValue("persistido@example.test");
    expect(screen.getByLabelText(/^Temas/)).toHaveValue("DevOps, Carreira");
  });

  it("loads availability once for a mentor selected by the public query", async () => {
    window.history.replaceState({}, "", "/participe/mentoria?mentor=aNa");
    const user = userEvent.setup();
    renderWithMui(<MentorDirectoryIsland mentors={[mentor]} />);

    expect(await screen.findByRole("heading", { name: "Horários de Ana" })).toBeInTheDocument();
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledTimes(1));
    expect(mocks.authFetch).toHaveBeenCalledWith(expect.stringContaining("mentorId=mentor-1"));

    await user.click(screen.getByRole("button", { name: "Ver horários de Ana" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledTimes(2));
  });
});
