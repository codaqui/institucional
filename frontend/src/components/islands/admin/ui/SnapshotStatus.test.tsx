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
