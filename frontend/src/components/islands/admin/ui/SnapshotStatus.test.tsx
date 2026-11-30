import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse, useFetchMock } from "../../../../test/http-mock";
import SnapshotStatus from "./SnapshotStatus";

describe("SnapshotStatus", () => {
  const fetchMock = useFetchMock();

  it("exibe a data do conteúdo público quando o snapshot tem generatedAt válido", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        projects: [],
      }),
    );

    renderWithMui(<SnapshotStatus path="/projects/index.json" />);

    const status = await screen.findByText(/Conteúdo público atualizado em/);
    expect(status).toHaveTextContent("25 de novembro de 2026");
    expect(status.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-11-25T01:52:14.797Z",
    );
    expect(fetchMock.current).toHaveBeenCalledWith("/projects/index.json");
  });

  it("suporta o snapshot de comunidades a partir do generatedAt do índice", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-27T12:00:00.000Z",
        communities: [],
      }),
    );

    renderWithMui(<SnapshotStatus path="/communities/index.json" />);

    const status = await screen.findByText(/Conteúdo público atualizado em/);
    expect(status).toHaveTextContent("27 de novembro de 2026");
    expect(fetchMock.current).toHaveBeenCalledWith("/communities/index.json");
  });

  it("omite o timestamp quando o snapshot não pode ser carregado", async () => {
    fetchMock.current.mockRejectedValue(new Error("offline"));

    const { container } = renderWithMui(
      <SnapshotStatus path="/announcements/index.json" />,
    );

    await vi.waitFor(() => expect(fetchMock.current).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();
  });

  it("omite o timestamp quando generatedAt está ausente ou inválido", async () => {
    fetchMock.current.mockResolvedValue(jsonResponse({ projects: [] }));
    const absent = renderWithMui(<SnapshotStatus path="/projects/index.json" />);
    await vi.waitFor(() => expect(fetchMock.current).toHaveBeenCalledTimes(1));
    expect(absent.container).toBeEmptyDOMElement();
    absent.unmount();

    fetchMock.current.mockResolvedValue(
      jsonResponse({ generatedAt: "ontem à noite" }),
    );
    const invalid = renderWithMui(<SnapshotStatus path="/projects/index.json" />);
    await vi.waitFor(() => expect(fetchMock.current).toHaveBeenCalledTimes(2));
    expect(invalid.container).toBeEmptyDOMElement();
  });
});

describe("SnapshotStatus com latestMutationAt", () => {
  const fetchMock = useFetchMock();

  it("sinaliza sincronização pendente quando a alteração é posterior ao snapshot", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        mentors: [],
      }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-28T10:00:00.000Z"
      />,
    );

    const status = await screen.findByText(/Sincronização pendente/);
    expect(status).toHaveTextContent(/não publica na hora/i);
    expect(status).toHaveTextContent(
      /próximo sync manual ou na sincronização diária/i,
    );
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();
    expect(fetchMock.current).toHaveBeenCalledWith("/mentors/index.json");
  });

  it("mantém a data de publicação quando a alteração é anterior ao snapshot", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        mentors: [],
      }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-20T10:00:00.000Z"
      />,
    );

    const status = await screen.findByText(/Conteúdo público atualizado em/);
    expect(status).toHaveTextContent("25 de novembro de 2026");
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
  });

  it("mantém a data de publicação quando a alteração é igual ao snapshot", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        mentors: [],
      }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-25T01:52:14.797Z"
      />,
    );

    expect(
      await screen.findByText(/Conteúdo público atualizado em/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
  });

  it("informa pendência sem inventar data quando o snapshot está ausente", async () => {
    fetchMock.current.mockRejectedValue(new Error("offline"));

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-28T10:00:00.000Z"
      />,
    );

    const status = await screen.findByText(/Sincronização pendente/);
    expect(status).toHaveTextContent(/ainda não há conteúdo público gerado/i);
    expect(status.querySelector("time")).toBeNull();
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();
  });

  it("omite o status quando o snapshot está ausente e não há alteração", async () => {
    fetchMock.current.mockRejectedValue(new Error("offline"));

    const { container } = renderWithMui(
      <SnapshotStatus path="/mentors/index.json" latestMutationAt={null} />,
    );

    await vi.waitFor(() => expect(fetchMock.current).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
  });

  it("ignora latestMutationAt inválido sem acusar pendência", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        mentors: [],
      }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="ontem à noite"
      />,
    );

    expect(
      await screen.findByText(/Conteúdo público atualizado em/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
  });

  it("trata generatedAt inválido como snapshot ausente", async () => {
    fetchMock.current.mockResolvedValue(
      jsonResponse({ generatedAt: "ontem à noite", mentors: [] }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-28T10:00:00.000Z"
      />,
    );

    const status = await screen.findByText(/Sincronização pendente/);
    expect(status).toHaveTextContent(/ainda não há conteúdo público gerado/i);
  });

  it("não exibe pendência antes do snapshot responder", async () => {
    let resolveFetch: (response: Response) => void = () => {};
    fetchMock.current.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    renderWithMui(
      <SnapshotStatus
        path="/mentors/index.json"
        latestMutationAt="2026-11-28T10:00:00.000Z"
      />,
    );

    await vi.waitFor(() => expect(fetchMock.current).toHaveBeenCalled());
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();

    resolveFetch(
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        mentors: [],
      }),
    );
    expect(await screen.findByText(/Sincronização pendente/)).toBeInTheDocument();
  });
});
