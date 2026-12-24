/** Search and secondary SEO metadata only: these aliases never rename imported servants. */
export type ServantFamilyAlias = {
  name: string;
  aliases: readonly string[];
};

export type ServantVariantAlias = {
  name: string;
  className: string;
  rarity?: number;
  aliases: readonly string[];
};

export const servantSearchAliases: {
  families: readonly ServantFamilyAlias[];
  variants: readonly ServantVariantAlias[];
  servants: Readonly<Record<number, readonly string[]>>;
} = {
  // A name phrase applies to every variant containing that phrase.
  // Use whole names for aliases that should not apply to a broader family.
  families: [
    { name: "Altria", aliases: ["Artoria", "Arturia", "Arthuria"] },
    { name: "Elisabeth", aliases: ["Elizabeth"] },
    { name: "Heracles", aliases: ["Hercules"] },
    { name: "Iskandar", aliases: ["Iskander"] },
    { name: "Enkidu", aliases: ["Enk"] },
    { name: "Ozymandias", aliases: ["Ozy"] },
    { name: "Gilgamesh", aliases: ["Gil"] },
    { name: "Scáthach", aliases: ["Shishou"] },
    { name: "Cú Chulainn", aliases: ["Cuchulainn"] },
    { name: "Xuanzang Sanzang", aliases: ["Sanzou", "Sanzo"] },
    { name: "Tam Lin Gawain", aliases: ["Barghest", "Fairy Knight Gawain"] },
    {
      name: "Tam Lin Tristan",
      aliases: ["Baobhan Sith", "Fairy Knight Tristan"],
    },
    {
      name: "Tam Lin Lancelot",
      aliases: ["Melusine", "Fairy Knight Lancelot"],
    },
    { name: "Altria Caster", aliases: ["Castoria"] },
    { name: "Katsushika Hokusai", aliases: ["Oei"] },
    { name: "Mysterious Heroine X", aliases: ["MHX"] },
    { name: "Mysterious Heroine X (Alter)", aliases: ["MHXA", "MHX Alter"] },
    { name: "Mysterious Heroine XX", aliases: ["MHXX"] },
    { name: "Mysterious Heroine XX (Alter)", aliases: ["MHXXA"] },

    // Spelling, punctuation, and transliteration fixes
    { name: "Mysterious Executor C.I.E.L", aliases: ["Ciel"] },
    { name: "Kukulcan", aliases: ["Kukulkan", "Kuku"] },
    { name: "Ptolemaîos", aliases: ["Ptolemy"] },
    { name: "Kōnstantînos XI", aliases: ["Constantine", "Constantine XI"] },
    { name: "Hephaistíon", aliases: ["Hephaestion", "Faker"] },
    { name: "Aśvatthāman", aliases: ["Ashwatthama"] },
    { name: "Aŋra Mainiiu", aliases: ["Angra Mainyu", "Angry Mango"] },
    { name: "Sessyoin Kiara", aliases: ["Sesshouin Kiara"] },
    { name: "Takeda Harunobu", aliases: ["Takeda Shingen", "Shingen"] },
    {
      name: "Attila the San(ta)",
      aliases: ["Altera the San(ta)", "Santa Altera", "Altera Santa"],
    },
    { name: "Brynhild", aliases: ["Brynhildr", "Bryn"] },
    { name: "Hai Bà Trưng", aliases: ["Trung Sisters"] },
    { name: "Urðr", aliases: ["Urdr", "Urd"] },

    // Community nicknames
    {
      name: "Zhuge Liang (Lord El-Melloi II)",
      aliases: ["Waver", "Waver Velvet"],
    },
    { name: "Jeanne d'Arc (Alter)", aliases: ["Jalter"] },
    {
      name: "Jeanne d'Arc Alter Santa Lily",
      aliases: ["Janta", "Santa Lily"],
    },
    { name: "Archetype: Earth", aliases: ["Arcueid", "Arc"] },
    { name: "Aesc the Rain Witch", aliases: ["Tonelico", "Summer Morgan"] },
    { name: '"First Hassan"', aliases: ["King Hassan", "Gramps"] },
    { name: "Lady Avalon", aliases: ["Proto Merlin", "Femlin"] },
    { name: "Space Ishtar", aliases: ["Spishtar", "Astarte"] },
    { name: "Arjuna (Alter)", aliases: ["Junao", "Godjuna"] },
    { name: "Grigori Rasputin", aliases: ["Kirei", "Kotomine Kirei"] },
    { name: "Great Stone Statue God", aliases: ["Jinako", "Ganesha"] },
    {
      name: "Mysterious Alter Ego Λ",
      aliases: ["Summer Melt", "Lambda", "Melt Lancer"],
    },
    {
      name: "Jade Rabbit",
      aliases: ["Summer Shiki", "Summer Ryougi Shiki", "Moon Shiki"],
    },
    {
      name: "Jeunesse Crane",
      aliases: ["Summer Crane", "Summer Miss Crane"],
    },
    {
      name: "Cait Cú Cerpriestess",
      aliases: ["Summer Baobhan Sith", "Summer Sith"],
    },
    { name: "Cnoc na Riabh Yaraan-doo", aliases: ["Knocknarea"] },
    { name: "UDK-Barghest", aliases: ["Summer Barghest"] },
    { name: "Okita Souji (Alter)", aliases: ["Okitan", "Majin Saber"] },
    { name: "Emiya (Assassin)", aliases: ["Kiritsugu", "Kerry"] },
    { name: "Chloe von Einzbern", aliases: ["Kuro"] },
    {
      name: "Koyanskaya of Light",
      aliases: ["Koyan Light", "Vitch", "Tamamo Vitch"],
    },
    { name: "Koyanskaya of Dark", aliases: ["Koyan Dark"] },
    { name: "U-Olga Marie", aliases: ["Olga", "Olga Marie"] },
    { name: "Oberon", aliases: ["Mothman"] },
    { name: "Sodom's Beast/Draco", aliases: ["Nero Draco", "Beast Nero"] },
    {
      name: "Mysterious Idol X (Alter)",
      aliases: ["MIXA", "Idol Ecchan"],
    },
    { name: "Qin Shi Huang", aliases: ["QSH"] },
    { name: "Osakabehime", aliases: ["Okki"] },
    { name: "Oda Nobunaga", aliases: ["Nobu"] },
    { name: "Quetzalcoatl", aliases: ["Quetz"] },
    {
      name: "Uesugi Kenshin",
      aliases: ["Ruler Kagetora", "Kagetora Ruler"],
    },
    { name: "Nero Claudius", aliases: ["Umu"] },
    { name: "Sasaki Kojirou", aliases: ["Regend"] },
    { name: "Abigail Williams", aliases: ["Abby"] },
    { name: "Atalante", aliases: ["Atalanta", "Nyanta"] },
    { name: "Atalante (Alter)", aliases: ["Nyalter"] },
    { name: "Arthur Pendragon (Prototype)", aliases: ["Proto Arthur"] },
    { name: "Cú Chulainn (Prototype)", aliases: ["Proto Cu"] },
    { name: "Hassan of the Hundred Personas", aliases: ["Hundred Faces"] },
  ],
  // Variant-specific aliases keyed by canonical name + class (and optional rarity).
  variants: [
    {
      name: "Altria Caster",
      className: "Berserker",
      aliases: [
        "Bakatoria",
        "Berserktoria",
        "Zerktoria",
        "Zerctoria",
        "Summer Castoria",
      ],
    },
    {
      name: "Queen Medb",
      className: "Saber",
      aliases: ["Summer Medb"],
    },
    {
      name: "Cú Chulainn",
      className: "Caster",
      aliases: ["CasCu"],
    },
    {
      name: "Ereshkigal",
      className: "Beast",
      aliases: ["Space Ereshkigal", "Speresh", "Space Eresh", "Beast Eresh"],
    },
    {
      name: "Ibuki-Douji",
      className: "Berserker",
      aliases: ["Summer Ibuki", "Sibuki"],
    },
    {
      name: "Scáthach-Skadi",
      className: "Ruler",
      aliases: ["Summer Skadi"],
    },
    {
      name: "Larva/Tiamat",
      className: "Archer",
      aliases: ["Summer Tiamat", "Tiamama"],
    },
    {
      name: "Passionlip",
      className: "Saber",
      aliases: ["Summer Lip", "Summer Passionlip"],
    },
    { name: "Kama", className: "Avenger", aliases: ["Summer Kama"] },
    { name: "Mélusine", className: "Ruler", aliases: ["Summer Melusine"] },
    {
      name: "BB",
      className: "Moon Cancer",
      rarity: 5,
      aliases: ["Summer BB"],
    },
    {
      name: "Altria Pendragon",
      className: "Archer",
      aliases: ["Squirtoria", "Archuria", "Summer Artoria"],
    },
    { name: "Altria Pendragon", className: "Lancer", aliases: ["Lartoria"] },
    {
      name: "Altria Pendragon",
      className: "Ruler",
      aliases: ["Bunnytoria", "Ruler Artoria"],
    },
    {
      name: "Altria Pendragon (Alter)",
      className: "Saber",
      aliases: ["Salter"],
    },
    {
      name: "Altria Pendragon (Alter)",
      className: "Lancer",
      aliases: ["Lalter"],
    },
    {
      name: "Altria Pendragon (Alter)",
      className: "Rider",
      aliases: ["Maid Alter", "Malter"],
    },
    {
      name: "Jeanne d'Arc (Alter)",
      className: "Berserker",
      aliases: ["Summer Jalter", "Jalter Berserker"],
    },
    { name: "Jeanne d'Arc", className: "Archer", aliases: ["Summer Jeanne"] },
    {
      name: "Miyamoto Musashi",
      className: "Berserker",
      aliases: ["Summer Musashi"],
    },
    {
      name: "Sessyoin Kiara",
      className: "Moon Cancer",
      aliases: ["Summer Kiara"],
    },
    { name: "Ryougi Shiki", className: "Saber", aliases: ["Void Shiki"] },
    {
      name: "Oda Nobunaga",
      className: "Avenger",
      aliases: ["Maou Nobu", "Demon King Nobunaga"],
    },
    { name: "Gilgamesh", className: "Caster", aliases: ["CasGil"] },
    { name: "Nero Claudius", className: "Caster", aliases: ["Summer Nero"] },
    { name: "Tamamo-no-Mae", className: "Lancer", aliases: ["Summer Tamamo"] },
    { name: "Mordred", className: "Rider", aliases: ["Summer Mordred"] },
    { name: "Lilith", className: "Rider", aliases: ["Summer Lilith"] },
  ],
  // For a variant-specific nickname, add its imported Servant.id here:
  // <id>: ["nickname", "another nickname"].
  servants: {},
};
