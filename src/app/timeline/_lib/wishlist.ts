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

export function loadWishlist(storage?: Storage): WishlistItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(wishlistStorageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WishlistItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as WishlistItem).key === "string" &&
        typeof (item as WishlistItem).name === "string" &&
        typeof (item as WishlistItem).startsAtIso === "string" &&
        ((item as WishlistItem).tier === "MUST_PULL" ||
          (item as WishlistItem).tier === "MAYBE"),
    );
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
  const without = items.filter((existing) => existing.key !== item.key);
  if (!tier) return without;
  return [...without, { ...item, tier }].sort((a, b) =>
    a.startsAtIso.localeCompare(b.startsAtIso),
  );
}
