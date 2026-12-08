import { describe, expect, it, vi } from "vitest";
import { getDetailsFocusableElements } from "~/app/timeline/_components/timeline-details-layer";

// Minimal DOM doubles keep this a unit test, without starting a browser.
function element(
  tagName: string,
  parent: HTMLElement | null = null,
  attributes: Record<string, string> = {},
) {
  const result = {
    tagName,
    parentElement: parent,
    hidden: false,
    getAttribute: (name: string) => attributes[name] ?? null,
    hasAttribute: (name: string) => Object.hasOwn(attributes, name),
    querySelector: vi.fn(),
    contains: (other: HTMLElement) => {
      for (
        let ancestor: HTMLElement | null = other;
        ancestor;
        ancestor = ancestor.parentElement
      )
        if (ancestor === (result as unknown as HTMLElement)) return true;
      return false;
    },
  };
  return result as unknown as HTMLElement;
}
function candidates(items: HTMLElement[]) {
  return { querySelectorAll: vi.fn(() => items) } as unknown as HTMLElement;
}

describe("details-layer focus candidates", () => {
  it("includes the disclosure toggle but skips links inside a closed disclosure", () => {
    const close = element("BUTTON");
    const details = element("DETAILS");
    const summary = element("SUMMARY", details);
    const link = element("A", details);
    const footer = element("BUTTON");
    vi.spyOn(details, "querySelector").mockReturnValue(summary);
    const container = candidates([close, summary, link, footer]);
    const find = vi.spyOn(container, "querySelectorAll");
    expect(getDetailsFocusableElements(container)).toEqual([
      close,
      summary,
      footer,
    ]);
    expect(find).toHaveBeenCalledWith(expect.stringContaining("summary"));
  });
  it("includes source links when their disclosure is open", () => {
    const details = element("DETAILS", null, { open: "" });
    const summary = element("SUMMARY", details);
    const link = element("A", details);
    expect(getDetailsFocusableElements(candidates([summary, link]))).toEqual([
      summary,
      link,
    ]);
  });
  it("excludes elements in hidden and aria-hidden ancestors", () => {
    const hidden = element("DIV");
    hidden.hidden = true;
    const ariaHidden = element("DIV", null, { "aria-hidden": "true" });
    expect(
      getDetailsFocusableElements(
        candidates([element("BUTTON", hidden), element("A", ariaHidden)]),
      ),
    ).toEqual([]);
  });
  it("does not expose a nested summary hidden by an outer closed disclosure", () => {
    const outer = element("DETAILS");
    const outerSummary = element("SUMMARY", outer);
    const inner = element("DETAILS", outer);
    const innerSummary = element("SUMMARY", inner);
    vi.spyOn(outer, "querySelector").mockReturnValue(outerSummary);
    vi.spyOn(inner, "querySelector").mockReturnValue(innerSummary);
    expect(
      getDetailsFocusableElements(candidates([outerSummary, innerSummary])),
    ).toEqual([outerSummary]);
  });
});
