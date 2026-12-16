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

    render(<PityCalculatorClient />);

    expect(screen.getByLabelText("Saint Quartz (SQ)")).toHaveProperty(
      "value",
      "600",
    );
    expect(screen.getByLabelText("Summon Tickets")).toHaveProperty(
      "value",
      "20",
    );
    expect(screen.getByLabelText("SQ Fragments")).toHaveProperty("value", "70");
    expect(screen.getByLabelText("Rate-up")).toHaveProperty("value", "sr-solo");
    expect(screen.getByText("No pity")).toBeTruthy();
    expect(screen.getByText("4★ rate-up has no hard pity")).toBeTruthy();
    expect(screen.getByText("Summon Odds")).toBeTruthy();
  });

  it("safely clamps negative, non-numeric, and oversized query params", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams(
        "sq=-50&tickets=notanumber&fragments=999999&preset=invalid-preset",
      ),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByLabelText("Saint Quartz (SQ)")).toHaveProperty(
      "value",
      "0",
    );
    expect(screen.getByLabelText("Summon Tickets")).toHaveProperty(
      "value",
      "0",
    );
    expect(screen.getByLabelText("SQ Fragments")).toHaveProperty(
      "value",
      "100000",
    );
    expect(screen.getByLabelText("Rate-up")).toHaveProperty(
      "value",
      "ssr-solo",
    );
  });

  it("shows Total Pulls, zero-suppressed breakdown, and pity shortfall for 300 SQ", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=300&tickets=0"),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByText("Total Pulls")).toBeTruthy();
    expect(screen.getByText("10 multis")).toBeTruthy();
    expect(screen.getByText("220 pulls short")).toBeTruthy();
    expect(screen.getByText("600 SQ needed")).toBeTruthy();
  });

  it("shows Pity reached when query params supply 900 SQ", () => {
    mockUseSearchParams.mockReturnValue(
      new URLSearchParams("sq=900&tickets=0"),
    );

    render(<PityCalculatorClient />);

    expect(screen.getByText("Pity reached")).toBeTruthy();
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

  it("exposes current 2.1% solo SR and 1.4% dual SR rate-up presets", () => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams());

    render(<PityCalculatorClient />);

    const select = screen.getByLabelText<HTMLSelectElement>("Rate-up");
    const labels = Array.from(select.options).map((o) => o.text);
    expect(labels).toContain("4★ (SR) Solo Rate-Up (2.1%)");
    expect(labels).toContain("4★ (SR) Dual Rate-Up (1.4%)");
  });
});
