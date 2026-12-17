import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import { jsonResponse } from "../../../test/http-mock";
import MemberMentorshipIsland from "./MemberMentorshipIsland";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn(), login: vi.fn() }));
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
    user: authState.user,
    login: mocks.login,
    authFetch: mocks.authFetch,
  }),
}));
vi.mock("./MenteeSessionsIsland", () => ({
  default: () => <div data-testid="mentee-area">Área do participante</div>,
}));
vi.mock("./MentorDashboardIsland", () => ({
  default: () => <div data-testid="mentor-panel">Painel do mentor</div>,
}));

const member = {
  sub: "member-1",
  githubId: "1",
  handle: "participante",
  name: "Participante",
  email: "participante@example.test",
  avatarUrl: "avatar",
  roles: ["membro"],
};

describe("MemberMentorshipIsland", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/membro/mentoria?session=session-1");
    authState.ready = true;
    authState.user = member;
    mocks.login.mockReset();
    mocks.authFetch.mockReset().mockResolvedValue(jsonResponse({ canMentor: false }));
  });

  it("offers login returning to the requested session detail", async () => {
    authState.user = null;
    const user = userEvent.setup();
    renderWithMui(<MemberMentorshipIsland />);

    await user.click(await screen.findByRole("button", { name: "Entrar com GitHub" }));

    expect(mocks.login).toHaveBeenCalledWith({
      returnTo: "/membro/mentoria?session=session-1",
    });
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });

  it("shows the participant area without mentor calls for a common member", async () => {
    renderWithMui(<MemberMentorshipIsland />);

    expect(await screen.findByTestId("mentee-area")).toBeInTheDocument();
    expect(screen.queryByTestId("mentor-panel")).not.toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
    expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/capabilities");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/mentorship/profile");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/mentorship/sessions");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/mentorship/availability/mine");
  });

  it("composes the mentor panel only when the program capability is true", async () => {
    mocks.authFetch.mockResolvedValue(jsonResponse({ canMentor: true }));
    renderWithMui(<MemberMentorshipIsland />);

    expect(await screen.findByTestId("mentor-panel")).toBeInTheDocument();
    expect(screen.getByTestId("mentee-area")).toBeInTheDocument();
  });

  it("ignores the generic mentor role when the capability is false", async () => {
    authState.user = { ...member, roles: ["mentor"] };
    renderWithMui(<MemberMentorshipIsland />);

    expect(await screen.findByTestId("mentee-area")).toBeInTheDocument();
    expect(screen.queryByTestId("mentor-panel")).not.toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the participant area available when the capability request fails", async () => {
    mocks.authFetch.mockResolvedValue(jsonResponse({ message: "offline" }, { status: 500 }));
    renderWithMui(<MemberMentorshipIsland />);

    expect(await screen.findByTestId("mentee-area")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/capacidade de mentor/i);
    expect(screen.queryByTestId("mentor-panel")).not.toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
  });
});
