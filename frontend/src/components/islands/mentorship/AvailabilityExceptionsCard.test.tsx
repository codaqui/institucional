import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import { jsonResponse } from "../../../test/http-mock";
import AvailabilityExceptionsCard from "./AvailabilityExceptionsCard";

const PATH = "/mentorship/availability/exceptions";
const holiday = {
  id: "exception-1",
  startDate: "2026-12-25",
  endDate: "2026-12-25",
  startTime: null,
  endTime: null,
  timeZone: "America/Sao_Paulo",
  reason: "Natal",
};
const lunch = {
  id: "exception-2",
  startDate: "2026-08-10",
  endDate: "2026-08-14",
  startTime: "12:00",
  endTime: "13:00",
  timeZone: "America/Chicago",
  reason: null,
};

let stored: Array<typeof holiday | typeof lunch> = [];
let saveResponse: () => Response;
const authFetch = vi.fn();

/** Corpo JSON da única chamada feita com `method`. */
function sentBody(method: string): [string, Record<string, unknown>] {
  const calls = authFetch.mock.calls.filter(
    ([, init]) => (init as RequestInit | undefined)?.method === method,
  );
  expect(calls).toHaveLength(1);
  const [path, init] = calls[0] as [string, RequestInit];
  return [path, JSON.parse(String(init.body)) as Record<string, unknown>];
}

async function renderCard() {
  renderWithMui(
    <AvailabilityExceptionsCard
      authFetch={authFetch}
      timeZones={["America/Sao_Paulo", "America/Chicago"]}
      defaultTimeZone="America/Sao_Paulo"
    />,
  );
  await waitFor(() =>
    expect(
      screen.queryByText("Carregando indisponibilidades…"),
    ).not.toBeInTheDocument(),
  );
  return {
    user: userEvent.setup(),
    form: within(
      screen.getByRole("form", { name: "Editor de indisponibilidade" }),
    ),
  };
}

/** `exact: false` porque o campo obrigatório ganha um asterisco no rótulo. */
const setField = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: false }), {
    target: { value },
  });

describe("AvailabilityExceptionsCard", () => {
  beforeEach(() => {
    stored = [];
    saveResponse = () =>
      jsonResponse({ ...holiday, scheduledSessions: 0 }, { status: 201 });
    authFetch.mockReset().mockImplementation(
      async (path: string, init?: RequestInit) => {
        if (path === `${PATH}/mine`) return jsonResponse(stored);
        if (init?.method === "DELETE")
          return new Response(null, { status: 204 });
        return saveResponse();
      },
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => vi.restoreAllMocks());

  it("shows the empty state when nothing is registered", async () => {
    await renderCard();

    expect(
      screen.getByText("Nenhuma indisponibilidade cadastrada."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("lists each exception with its period, time zone and reason", async () => {
    stored = [lunch, holiday];
    await renderCard();
    const list = within(
      screen.getByRole("list", { name: "Indisponibilidades cadastradas" }),
    );

    expect(
      list.getByText("10/08/2026 a 14/08/2026, das 12:00 às 13:00"),
    ).toBeInTheDocument();
    expect(list.getByText("America/Chicago")).toBeInTheDocument();
    expect(list.getByText("25/12/2026, dia inteiro")).toBeInTheDocument();
    expect(list.getByText("America/Sao_Paulo · Natal")).toBeInTheDocument();
  });

  it("creates a full-day exception for a single date", async () => {
    const { user } = await renderCard();
    setField("Primeiro dia", "2026-12-25");
    setField("Motivo (opcional)", "  Natal  ");
    stored = [holiday];
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );

    expect(
      await screen.findByText("Indisponibilidade salva."),
    ).toBeInTheDocument();
    expect(sentBody("POST")).toEqual([
      PATH,
      {
        startDate: "2026-12-25",
        endDate: "2026-12-25",
        startTime: null,
        endTime: null,
        timeZone: "America/Sao_Paulo",
        reason: "Natal",
      },
    ]);
    expect(screen.getByText("25/12/2026, dia inteiro")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Primeiro dia/)).toHaveValue("");
  });

  it("creates a partial window over a date range in another time zone", async () => {
    const { user } = await renderCard();
    setField("Primeiro dia", "2026-08-10");
    setField("Último dia", "2026-08-14");
    await user.click(screen.getByLabelText("Dia inteiro"));
    setField("Início do bloqueio", "12:00");
    setField("Fim do bloqueio", "13:00");
    await user.selectOptions(
      screen.getByLabelText("Fuso do bloqueio"),
      "America/Chicago",
    );
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );

    await screen.findByText("Indisponibilidade salva.");
    expect(sentBody("POST")[1]).toEqual({
      startDate: "2026-08-10",
      endDate: "2026-08-14",
      startTime: "12:00",
      endTime: "13:00",
      timeZone: "America/Chicago",
      reason: null,
    });
  });

  it.each([
    ["no first day", {}, "Informe o primeiro dia."],
    [
      "a last day before the first",
      { "Primeiro dia": "2026-12-25", "Último dia": "2026-12-24" },
      "O último dia deve ser igual ou posterior ao primeiro.",
    ],
    [
      "a window that ends before it starts",
      {
        "Primeiro dia": "2026-12-25",
        "Início do bloqueio": "13:00",
        "Fim do bloqueio": "12:00",
      },
      "Informe o início e o fim do bloqueio, com o início antes do fim.",
    ],
    [
      "a window without an end",
      { "Primeiro dia": "2026-12-25", "Início do bloqueio": "13:00" },
      "Informe o início e o fim do bloqueio, com o início antes do fim.",
    ],
  ])(
    "blocks the submit with %s and moves focus to the error",
    async (_case, fields, message) => {
      const { user, form } = await renderCard();
      if (Object.keys(fields).some((label) => label.includes("bloqueio")))
        await user.click(screen.getByLabelText("Dia inteiro"));
      for (const [label, value] of Object.entries(fields))
        setField(label, value);
      await user.click(
        screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
      );

      const alert = await form.findByRole("alert");
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveFocus();
      expect(authFetch).toHaveBeenCalledTimes(1);
    },
  );

  it("warns about sessions already scheduled inside the saved exception", async () => {
    saveResponse = () =>
      jsonResponse({ ...holiday, scheduledSessions: 2 }, { status: 201 });
    const { user, form } = await renderCard();
    setField("Primeiro dia", "2026-12-25");
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );

    expect(await form.findByRole("alert")).toHaveTextContent(
      "Indisponibilidade salva. Há 2 sessões já marcadas nesse período, e elas continuam valendo. Para desmarcar, cancele na lista de sessões abaixo.",
    );

    saveResponse = () =>
      jsonResponse({ ...holiday, scheduledSessions: 1 }, { status: 201 });
    setField("Primeiro dia", "2026-12-26");
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );

    await waitFor(() =>
      expect(form.getByRole("alert")).toHaveTextContent(
        "Há 1 sessão já marcada nesse período, e ela continua valendo.",
      ),
    );
  });

  it("edits an exception in place and can give the edit up", async () => {
    stored = [lunch];
    const { user } = await renderCard();
    const edit = screen.getByRole("button", {
      name: "Editar indisponibilidade de 10/08/2026 a 14/08/2026, das 12:00 às 13:00",
    });

    await user.click(edit);
    expect(screen.getByLabelText(/^Primeiro dia/)).toHaveValue("2026-08-10");
    expect(screen.getByLabelText("Dia inteiro")).not.toBeChecked();
    expect(screen.getByLabelText("Fuso do bloqueio")).toHaveValue(
      "America/Chicago",
    );
    await user.click(screen.getByRole("button", { name: "Cancelar edição" }));
    expect(screen.getByLabelText(/^Primeiro dia/)).toHaveValue("");
    expect(screen.getByLabelText("Dia inteiro")).toBeChecked();

    await user.click(edit);
    setField("Último dia", "2026-08-12");
    await user.click(
      screen.getByRole("button", { name: "Salvar indisponibilidade" }),
    );

    await screen.findByText("Indisponibilidade salva.");
    expect(sentBody("PUT")).toEqual([
      `${PATH}/exception-2`,
      expect.objectContaining({
        startDate: "2026-08-10",
        endDate: "2026-08-12",
        startTime: "12:00",
        endTime: "13:00",
        timeZone: "America/Chicago",
      }),
    ]);
    expect(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    ).toBeInTheDocument();
  });

  it("removes an exception only after the mentor confirms", async () => {
    stored = [holiday];
    const { user } = await renderCard();
    const remove = screen.getByRole("button", {
      name: "Remover indisponibilidade de 25/12/2026, dia inteiro",
    });

    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await user.click(remove);
    expect(authFetch).toHaveBeenCalledTimes(1);

    stored = [];
    await user.click(remove);

    expect(
      await screen.findByText("Indisponibilidade removida."),
    ).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith(`${PATH}/exception-1`, {
      method: "DELETE",
    });
    expect(
      screen.getByText("Nenhuma indisponibilidade cadastrada."),
    ).toBeInTheDocument();
  });

  it("shows the reason the server gave when it refuses the change and keeps the form filled", async () => {
    saveResponse = () =>
      jsonResponse(
        { message: "O intervalo pode ter no máximo um ano." },
        { status: 400 },
      );
    const { user, form } = await renderCard();
    setField("Primeiro dia", "2026-01-01");
    setField("Último dia", "2027-06-01");
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );

    expect(await form.findByRole("alert")).toHaveTextContent(
      "O intervalo pode ter no máximo um ano.",
    );
    expect(screen.getByLabelText(/^Primeiro dia/)).toHaveValue("2026-01-01");

    authFetch.mockRejectedValueOnce(new Error("offline"));
    await user.click(
      screen.getByRole("button", { name: "Adicionar indisponibilidade" }),
    );
    await waitFor(() =>
      expect(form.getByRole("alert")).toHaveTextContent(
        "Não foi possível salvar a indisponibilidade.",
      ),
    );
  });

  it("offers a retry when the list cannot be loaded", async () => {
    authFetch.mockResolvedValueOnce(jsonResponse({}, { status: 500 }));
    const { user } = await renderCard();
    expect(
      screen.getByText("Não foi possível carregar as indisponibilidades."),
    ).toBeInTheDocument();

    stored = [holiday];
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));

    expect(
      await screen.findByText("25/12/2026, dia inteiro"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Não foi possível carregar as indisponibilidades."),
    ).not.toBeInTheDocument();
  });
});
