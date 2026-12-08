import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), findUnique: vi.fn() }));
vi.mock("~/server/auth", () => ({ auth: mocks.auth }));
vi.mock("~/server/db", () => ({
  db: { user: { findUnique: mocks.findUnique } },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("~/app/curator/_components/curator-dashboard", () => ({
  CuratorDashboard: () => <div>Editor</div>,
}));
import CuratorPage, { dynamic, metadata } from "~/app/curator/page";
describe("private curator page", () => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects anonymous requests before any role query", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(CuratorPage()).rejects.toThrow("NOT_FOUND");
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
  it("rejects normal accounts and renders only for a current curator", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "account" } });
    mocks.findUnique.mockResolvedValue({ isCurator: false });
    await expect(CuratorPage()).rejects.toThrow("NOT_FOUND");
    mocks.findUnique.mockResolvedValue({ isCurator: true });
    await expect(CuratorPage()).resolves.toBeDefined();
  });
  it("is dynamic and excluded from search indexing", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
