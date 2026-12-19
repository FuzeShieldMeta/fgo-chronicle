import { z } from "zod";

export const wishlistTierSchema = z.enum(["MUST_PULL", "MAYBE"]);

export type WishlistTier = z.infer<typeof wishlistTierSchema>;

export const wishlistItemSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  startsAtIso: z.string().min(1),
  tier: wishlistTierSchema,
  servantName: z.string().optional(),
});

export type WishlistItem = z.infer<typeof wishlistItemSchema>;

export const wishlistStorageKey = "fgo-chronicle:wishlist:v1";

export function normaliseWishlistKey(key: string): string {
  if (
    key.startsWith("campaign:campaign:") ||
    key.startsWith("campaign:publisher:")
  ) {
    return key.slice("campaign:".length);
  }
  return key;
}

export function loadWishlist(storage?: Storage): WishlistItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(wishlistStorageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const byKey = new Map<string, WishlistItem>();
    for (const item of parsed) {
      if (
        !item ||
        typeof item !== "object" ||
        typeof (item as WishlistItem).key !== "string" ||
        typeof (item as WishlistItem).name !== "string" ||
        typeof (item as WishlistItem).startsAtIso !== "string" ||
        ((item as WishlistItem).tier !== "MUST_PULL" &&
          (item as WishlistItem).tier !== "MAYBE")
      ) {
        continue;
      }
      const typed = item as WishlistItem;
      const key = normaliseWishlistKey(typed.key);
      if (!byKey.has(key) || typed.key === key) {
        byKey.set(key, { ...typed, key });
      }
    }
    return [...byKey.values()];
  } catch {
    return [];
  }
}

export function saveWishlist(
  storage: Storage | undefined,
  items: readonly WishlistItem[],
) {
  if (!storage) return;
  try {
    storage.setItem(wishlistStorageKey, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function setWishlistTier(
  items: readonly WishlistItem[],
  item: Omit<WishlistItem, "tier">,
  tier: WishlistTier | null,
): WishlistItem[] {
  const key = normaliseWishlistKey(item.key);
  const without = items.filter(
    (existing) => normaliseWishlistKey(existing.key) !== key,
  );
  if (!tier) return without;
  return [...without, { ...item, key, tier }].sort((a, b) =>
    a.startsAtIso.localeCompare(b.startsAtIso),
  );
}
