// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockUseSearchParams = vi.fn<() => URLSearchParams>();

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockUseSearchParams(),
}));

import { PityCalculatorClient } from "~/app/pity-calculator/_components/pity-calculator-client";

afterEach(() => {
  cleanup();
  mockUseSearchParams.mockReset();
});

describe("PityCalculatorClient", () => {
  it("hydrates initial inputs and preset from URL search params", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=600&tickets=20&fragments=70&preset=sr-solo"),
    );

    const { container } = render(<PityCalculatorClient />);

    expect(screen.getByLabelText("Saint Quartz")).toHaveProperty(
      "value",
      "600",
    );
    expect(screen.getByLabelText("Summon Tickets")).toHaveProperty(
      "value",
      "20",
    );
    expect(screen.getByLabelText("Fragments")).toHaveProperty("value", "70");
    expect(screen.getByLabelText("Rate-up")).toHaveProperty("value", "sr-solo");
    expect(screen.getByText("No hard pity")).toBeTruthy();
    expect(screen.getByText("Summon Odds")).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: "interactive planner" }),
    ).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "interactive planner" })).toHaveLength(1);
    expect(container.textContent).not.toContain("→");
    expect(container.textContent).not.toMatch(/5★|4★|\bSolo\b/i);
  });

  it("safely clamps negative, non-numeric, and oversized query params", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams(
        "sq=-50&tickets=notanumber&fragments=999999&preset=invalid-preset",
      ),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByLabelText("Saint Quartz")).toHaveProperty("value", "0");
    expect(screen.getByLabelText("Summon Tickets")).toHaveProperty(
      "value",
      "0",
    );
    expect(screen.getByLabelText("Fragments")).toHaveProperty(
      "value",
      "100000",
    );
    expect(screen.getByLabelText("Rate-up")).toHaveProperty(
      "value",
      "ssr-solo",
    );
  });

  it("shows compact pull summary, zero-suppressed breakdown, and pity shortfall for 300 SQ", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=300&tickets=0"),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByText("110 pulls")).toBeTruthy();
    expect(screen.getByText("(10 multis)")).toBeTruthy();
    expect(screen.getByText("220 short of pity")).toBeTruthy();
    expect(screen.getByText(/600 SQ needed for hard pity/)).toBeTruthy();
  });

  it("shows Pity reached when query params supply 900 SQ", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=900&tickets=0"),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByText("Pity reached")).toBeTruthy();
    expect(screen.getByText(/Guaranteed ★5 on pull 330/)).toBeTruthy();
  });

  it("omits breakdown clutter when total pulls is 0", () => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams("sq=0&tickets=0"));

    render(<PityCalculatorClient />);

    expect(screen.getByText("0 pulls")).toBeTruthy();
    expect(screen.queryByText(/0 multis/)).toBeNull();
  });

  it("copies the current query-param URL when Share odds is clicked", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=450&tickets=15&fragments=35&preset=ssr-solo"),
    );

    render(<PityCalculatorClient />);

    const shareButton = screen.getByRole("button", { name: "Share odds" });
    fireEvent.click(shareButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/pity-calculator?sq=450&tickets=15&fragments=35&preset=ssr-solo`,
      );
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });
  });

  it("exposes standardised ★5 and ★4 rate-up preset labels", () => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams());

    render(<PityCalculatorClient />);

    const select = screen.getByLabelText<HTMLSelectElement>("Rate-up");
    const labels = Array.from(select.options).map((o) => o.text);
    expect(labels).toEqual([
      "★5 Rate-Up (0.8%)",
      "★4 Single Rate-Up (2.1%)",
      "★4 Dual Rate-Up (1.4%)",
    ]);
  });
});
