import { describe, expect, it, vi } from "vitest";
import {
  parseCuratorAccessArguments,
  manageCuratorAccess,
} from "../../scripts/lib/curator-access.mjs";
describe("curator management command", () => {
  it("requires an exact account, confirmation, and reason", () => {
    expect(() => parseCuratorAccessArguments(["grant", "account"])).toThrow();
    expect(() =>
      parseCuratorAccessArguments(["grant", "account", "--confirm"]),
    ).toThrow();
    expect(() =>
      parseCuratorAccessArguments([
        "grant",
        "account",
        "--confirm",
        "--reason=Reviewed account",
        "--role=admin",
      ]),
    ).toThrow();
    expect(
      parseCuratorAccessArguments([
        "grant",
        "account",
        "--confirm",
        "--reason=Reviewed account",
      ]),
    ).toEqual({
      action: "grant",
      userId: "account",
      reason: "Reviewed account",
    });
  });
  it("never grants access to a nonexistent account", async () => {
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
      curatorChange: { create: vi.fn() },
      $queryRaw: vi.fn(),
    };
    const db = { $transaction: vi.fn((callback) => callback(tx)) };
    await expect(
      manageCuratorAccess(db, {
        action: "grant",
        userId: "unknown",
        reason: "Review",
      }),
    ).rejects.toThrow("does not exist");
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.curatorChange.create).not.toHaveBeenCalled();
  });
});
