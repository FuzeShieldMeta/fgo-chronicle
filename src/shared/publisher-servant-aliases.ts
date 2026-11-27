/**
 * Official publisher servant names that differ from Atlas JP's basic_servant.json.
 * Importer-only: every entry is verified against Atlas collectionNo, canonicalName,
 * className, and rarity before matching. Search-only community nicknames belong in
 * src/shared/servant-search-aliases.ts instead.
 */
export interface PublisherServantAlias {
  readonly canonicalName: string;
  readonly className: string;
  readonly rarity: number;
  readonly names: readonly string[];
  readonly sourceUrl: string;
}

export const JP_PUBLISHER_SERVANT_ALIASES: ReadonlyMap<
  number,
  PublisherServantAlias
> = new Map([
  [
    96,
    {
      canonicalName: "巌窟王",
      className: "avenger",
      rarity: 5,
      names: ["巌窟王 エドモン・ダンテス"],
      sourceUrl: "https://news.fate-go.jp/2022/1st_improve_pu1/",
    },
  ],
]);
