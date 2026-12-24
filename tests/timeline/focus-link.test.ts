import { describe, expect, it } from "vitest";
import {
  buildFocusHref,
  matchFocusEntry,
  readFocusTargetFromLocation,
  stripFocusFromUrl,
} from "~/app/timeline/_lib/focus-link";

describe("focus-link helpers", () => {
  it("builds canonical hash focus hrefs", () => {
    expect(buildFocusHref("banner:abc")).toBe("/#focus=banner%3Aabc");
    expect(buildFocusHref("event:ny-2027")).toBe("/#focus=event%3Any-2027");
  });

  it("reads #focus= with priority over legacy ?focus= and ignores empty values", () => {
    expect(
      readFocusTargetFromLocation({
        hash: "#focus=banner%3Ahash-1",
        search: "?focus=banner%3Aquery-1",
      }),
    ).toBe("banner:hash-1");
    expect(
      readFocusTargetFromLocation({
        hash: "",
        search: "?focus=banner%3Aquery-1",
      }),
    ).toBe("banner:query-1");
    expect(
      readFocusTargetFromLocation({
        hash: "#other=1",
        search: "?focus=",
      }),
    ).toBeNull();
  });

  it("strips focus from both hash and query while preserving other parameters", () => {
    expect(
      stripFocusFromUrl(
        "https://fgochronicle.com/?error=Test#focus=banner%3A1",
      ),
    ).toBe("/?error=Test");
    expect(
      stripFocusFromUrl("https://fgochronicle.com/?focus=banner%3A1"),
    ).toBe("/");
    expect(stripFocusFromUrl("https://fgochronicle.com/")).toBeNull();
  });

  it("matches direct, double-prefixed, and lineup-suffixed banner keys", () => {
    const entries = [{ key: "banner:abc" }, { key: "event:ny" }];
    expect(matchFocusEntry(entries, "banner:abc")?.key).toBe("banner:abc");
    expect(matchFocusEntry(entries, "banner:banner:abc")?.key).toBe(
      "banner:abc",
    );
    expect(matchFocusEntry(entries, "banner:abc:lineup1")?.key).toBe(
      "banner:abc",
    );
    expect(matchFocusEntry(entries, "event:ny")?.key).toBe("event:ny");
    expect(matchFocusEntry(entries, "banner:missing")).toBeUndefined();
  });
});
