// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ServantDirectoryClient } from "~/app/servants/_components/servant-directory-client";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/servants");
});

const sampleServants = [
  [10, "Cu Chulainn", "Lancer", 3, null, Date.UTC(2027, 4, 1), 0, 3, 0, false],
  [309, "Morgan", "Berserker", 5, null, Date.UTC(2027, 0, 1), 0, 0, 2, false],
  [430, "Richard I", "Saber", 5, null, Date.UTC(2027, 0, 1), 0, 1, 1, false],
  [50, "Angra Mainyu", "Avenger", null, null, null, 1, 0, 0, false],
] as const;

describe("ServantDirectoryClient sorting, zero-result recovery, and search shortcuts", () => {
  it("supports Most upcoming banners, Newest Servants, and null-rarity-last sorting", () => {
    render(
      <ServantDirectoryClient
        bannerNames={["Pickup", null]}
        servants={[...sampleServants]}
      />,
    );

    // Default upcoming only: Richard I (Jan 2027, 1 std) before Cu Chulainn (May 2027, 3 std)
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/servants/430-richard-i", "/servants/10-cu-chulainn"]);

    // Sort by most upcoming banners -> Cu Chulainn (3) before Richard I (1)
    fireEvent.change(screen.getByRole("combobox", { name: /sort by/i }), {
      target: { value: "banners" },
    });
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/servants/10-cu-chulainn", "/servants/430-richard-i"]);

    // Sort by newest Servants -> Richard I (430) before Cu Chulainn (10)
    fireEvent.change(screen.getByRole("combobox", { name: /sort by/i }), {
      target: { value: "id-desc" },
    });
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/servants/430-richard-i", "/servants/10-cu-chulainn"]);

    // Uncheck upcoming only and sort by rarity -> null rarity (Angra Mainyu) sorts strictly last
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Upcoming pickup only" }),
    );
    fireEvent.change(screen.getByRole("combobox", { name: /sort by/i }), {
      target: { value: "rarity" },
    });
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs.at(-1)).toBe("/servants/50-angra-mainyu");
  });

  it("shows hidden-match recovery buttons when Paid SQ or upcoming filter hides results, plus inline Clear and keyboard shortcuts", () => {
    render(
      <ServantDirectoryClient
        bannerNames={["Pickup", null]}
        servants={[...sampleServants]}
      />,
    );

    const searchInput = screen.getByRole<HTMLInputElement>("searchbox", {
      name: /Servant name/i,
    });

    // Press "/" focuses search input
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(searchInput);

    // Search for Morgan (Paid SQ only -> hidden by default upcoming filter without Include Paid SQ)
    fireEvent.change(searchInput, { target: { value: "Morgan" } });
    expect(screen.queryByRole("link")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Include Paid SQ (1)" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Show all Servants including no upcoming pickup (1)",
      }),
    ).toBeTruthy();

    // One-click recovery enables Include Paid SQ and reveals Morgan
    fireEvent.click(
      screen.getByRole("button", { name: "Include Paid SQ (1)" }),
    );
    expect(screen.getByRole("link", { name: /Morgan/i })).toBeTruthy();

    // Cmd/Ctrl+K refocuses search input even when focus is elsewhere
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(searchInput);

    // Inline Clear button clears the query
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(searchInput.value).toBe("");

    // Escape clears a non-empty search query consistently across browsers
    fireEvent.change(searchInput, { target: { value: "Richard" } });
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput.value).toBe("");
  });
});
