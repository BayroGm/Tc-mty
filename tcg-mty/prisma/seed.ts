import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { CONDITION_FACTOR, feeFor, indexedPriceCents, usdCentsToMxnCents } from "../src/lib/config";
import { postLedgerEntry, type LedgerEntryInput } from "../src/lib/ledger";
import { clabeCheckDigit } from "../src/lib/clabe";

const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./dev.db" });
const db = new PrismaClient({ adapter });

const RATE = 18.2;
const ESCROW_BPS = 600;
const QR_BPS = 350;
const HOUR = 3600_000;
const mxn = (pesos: number) => pesos * 100;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

type Meta = Record<string, string | number | null>;
type SeedCard = {
  key: string;
  game: "MTG" | "POKEMON" | "YUGIOH" | "ONE_PIECE";
  externalId: string;
  name: string;
  setCode: string;
  setName: string;
  num: string;
  rarity: string;
  img: string;
  usd: number | null;
  usdFoil: number | null;
  metadata: Meta;
};

const mtg = (key: string, name: string, id: string, set: string, setName: string, num: string, rarity: string, img: string, usd: number, usdFoil: number | null, typeLine: string): SeedCard => ({
  key,
  game: "MTG",
  externalId: id,
  name,
  setCode: set.toUpperCase(),
  setName,
  num,
  rarity,
  img,
  usd,
  usdFoil,
  metadata: { typeLine, manaCost: null, artist: null },
});

const CARDS: SeedCard[] = [
  mtg("sol", "Sol Ring", "fc817e07-c1f3-469f-9cf7-0945dea7400f", "trc", "Star Trek Commander", "499", "uncommon", "https://cards.scryfall.io/normal/front/f/c/fc817e07-c1f3-469f-9cf7-0945dea7400f.jpg?1793021181", 1.47, null, "Artifact"),
  mtg("rhystic", "Rhystic Study", "9f37c5b6-a59c-45cd-9a99-e9357fe9ea1b", "j22", "Jumpstart 2022", "114", "rare", "https://cards.scryfall.io/normal/front/9/f/9f37c5b6-a59c-45cd-9a99-e9357fe9ea1b.jpg?1783919146", 67.73, null, "Enchantment"),
  mtg("ring", "The One Ring", "d5806e68-1054-458e-866d-1f2470f682b2", "ltr", "The Lord of the Rings: Tales of Middle-earth", "246", "mythic", "https://cards.scryfall.io/normal/front/d/5/d5806e68-1054-458e-866d-1f2470f682b2.jpg?1790212038", 106.45, 124.67, "Legendary Artifact"),
  mtg("ragavan", "Ragavan, Nimble Pilferer", "a9738cda-adb1-47fb-9f4c-ecd930228c4d", "mh2", "Modern Horizons 2", "138", "mythic", "https://cards.scryfall.io/normal/front/a/9/a9738cda-adb1-47fb-9f4c-ecd930228c4d.jpg?1791803835", 39.46, 53.72, "Legendary Creature — Monkey Pirate"),
  mtg("sheoldred", "Sheoldred, the Apocalypse", "d67be074-cdd4-41d9-ac89-0a0456c4e4b2", "dmu", "Dominaria United", "107", "mythic", "https://cards.scryfall.io/normal/front/d/6/d67be074-cdd4-41d9-ac89-0a0456c4e4b2.jpg?1783921327", 99.72, 109.3, "Legendary Creature — Phyrexian Praetor"),
  mtg("bolt", "Lightning Bolt", "7673784e-db4b-43a1-8d55-1bb9fc1e284f", "msc", "Marvel Super Heroes Commander", "806", "uncommon", "https://cards.scryfall.io/normal/front/7/6/7673784e-db4b-43a1-8d55-1bb9fc1e284f.jpg?1783903008", 0.86, 3.09, "Instant"),
  mtg("rift", "Cyclonic Rift", "dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe", "rvr", "Ravnica Remastered", "40", "mythic", "https://cards.scryfall.io/normal/front/d/f/dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe.jpg?1783913339", 38.12, 42.32, "Instant"),
  mtg("atraxa", "Atraxa, Grand Unifier", "4a1f905f-1d55-4d02-9d24-e58070793d3f", "one", "Phyrexia: All Will Be One", "196", "mythic", "https://cards.scryfall.io/normal/front/4/a/4a1f905f-1d55-4d02-9d24-e58070793d3f.jpg?1783918003", 17.64, 21.21, "Legendary Creature — Phyrexian Angel"),
  mtg("bowmasters", "Orcish Bowmasters", "7c024bae-5631-4e20-ac69-df392ac9e109", "ltr", "The Lord of the Rings: Tales of Middle-earth", "103", "rare", "https://cards.scryfall.io/normal/front/7/c/7c024bae-5631-4e20-ac69-df392ac9e109.jpg?1783916299", 37.97, 41.06, "Creature — Orc Archer"),
  mtg("tithe", "Smothering Tithe", "861b5889-0183-4bee-afeb-a4b2aa700a8e", "cmm", "Commander Masters", "57", "mythic", "https://cards.scryfall.io/normal/front/8/6/861b5889-0183-4bee-afeb-a4b2aa700a8e.jpg?1783915712", 61.97, 64.53, "Enchantment"),
  mtg("dockside", "Dockside Extortionist", "9e2e3efb-75cb-430f-b9f4-cb58f3aeb91b", "2x2", "Double Masters 2022", "107", "mythic", "https://cards.scryfall.io/normal/front/9/e/9e2e3efb-75cb-430f-b9f4-cb58f3aeb91b.jpg?1783921889", 9.07, 18.71, "Creature — Goblin Pirate"),
  mtg("swords", "Swords to Plowshares", "4645eebf-c9fc-4ee7-b646-61dc1205b4b0", "trc", "Star Trek Commander", "429", "uncommon", "https://cards.scryfall.io/normal/front/4/6/4645eebf-c9fc-4ee7-b646-61dc1205b4b0.jpg?1793111861", 1.17, null, "Instant"),
  mtg("seize", "Thoughtseize", "b281a308-ab6b-47b6-bec7-632c9aaecede", "2xm", "Double Masters", "109", "rare", "https://cards.scryfall.io/normal/front/b/2/b281a308-ab6b-47b6-bec7-632c9aaecede.jpg?1783930173", 8.02, 14.69, "Sorcery"),
  mtg("elves", "Llanowar Elves", "6a0b230b-d391-4998-a3f7-7b158a0ec2cd", "fdn", "Foundations", "227", "common", "https://cards.scryfall.io/normal/front/6/a/6a0b230b-d391-4998-a3f7-7b158a0ec2cd.jpg?1783909057", 0.37, 0.71, "Creature — Elf Druid"),
  mtg("counter", "Counterspell", "4f616706-ec97-4923-bb1e-11a69fbaa1f8", "dsc", "Duskmourn: House of Horror Commander", "114", "uncommon", "https://cards.scryfall.io/normal/front/4/f/4f616706-ec97-4923-bb1e-11a69fbaa1f8.jpg?1783909630", 3.99, null, "Instant"),
  {
    key: "umbreon",
    game: "POKEMON",
    externalId: "swsh7-215",
    name: "Umbreon VMAX",
    setCode: "EVS",
    setName: "Evolving Skies",
    num: "215",
    rarity: "Rare Rainbow",
    img: "https://images.pokemontcg.io/swsh7/215_hires.png",
    usd: null,
    usdFoil: 2264.7,
    metadata: { supertype: "Pokémon", subtypes: "VMAX", hp: "310", types: "Darkness" },
  },
  {
    key: "charizard",
    game: "POKEMON",
    externalId: "base1-4",
    name: "Charizard",
    setCode: "BS",
    setName: "Base",
    num: "4",
    rarity: "Rare Holo",
    img: "https://images.pokemontcg.io/base1/4_hires.png",
    usd: null,
    usdFoil: 954.65,
    metadata: { supertype: "Pokémon", subtypes: "Stage 2", hp: "120", types: "Fire" },
  },
  {
    key: "ash",
    game: "YUGIOH",
    externalId: "14558127:MP22-EN257:(PScR)",
    name: "Ash Blossom & Joyous Spring",
    setCode: "MP22",
    setName: "2022 Tin of the Pharaoh's Gods",
    num: "MP22-EN257",
    rarity: "Prismatic Secret Rare",
    img: "https://images.ygoprodeck.com/images/cards/14558127.jpg",
    usd: null,
    usdFoil: 0.43,
    metadata: { cardType: "Tuner Monster", attribute: "FIRE", race: "Zombie", level: 3, atk: 0, def: 1800 },
  },
  {
    key: "blueeyes",
    game: "YUGIOH",
    externalId: "89631139:CT13-EN008:(UR)",
    name: "Blue-Eyes White Dragon",
    setCode: "CT13",
    setName: "2016 Mega-Tins",
    num: "CT13-EN008",
    rarity: "Ultra Rare",
    img: "https://images.ygoprodeck.com/images/cards/89631139.jpg",
    usd: null,
    usdFoil: 74.49,
    metadata: { cardType: "Normal Monster", attribute: "LIGHT", race: "Dragon", level: 8, atk: 3000, def: 2500 },
  },
  {
    key: "shanks",
    game: "ONE_PIECE",
    externalId: "OP01-120",
    name: "Shanks",
    setCode: "OP-01",
    setName: "Romance Dawn",
    num: "OP01-120",
    rarity: "SEC",
    img: "https://optcgapi.com/media/static/Card_Images/OP01-120.jpg",
    usd: null,
    usdFoil: 5.48,
    metadata: { color: "Red", cardType: "Character", cost: "9", power: "10000", counter: 0, attribute: "Slash", subTypes: "The Four Emperors Red-Haired Pirates" },
  },
  {
    key: "luffy",
    game: "ONE_PIECE",
    externalId: "OP05-119",
    name: "Monkey.D.Luffy (119)",
    setCode: "OP-05",
    setName: "Awakening of the New Era",
    num: "OP05-119",
    rarity: "SEC",
    img: "https://optcgapi.com/media/static/Card_Images/OP05-119.jpg",
    usd: null,
    usdFoil: 27.17,
    metadata: { color: "Purple", cardType: "Character", cost: "10", power: "12000", counter: 0, attribute: "Strike", subTypes: "Straw Hat Crew The Four Emperors" },
  },
];

async function resetDatabase() {
  const triggerSql = readFileSync(join(process.cwd(), "prisma", "sql", "ledger-triggers.sql"), "utf8");
  const triggers = triggerSql
    .split(/END;\s*/)
    .map((chunk) => chunk.replace(/^\s*--.*$/gm, "").trim())
    .filter((chunk) => chunk.startsWith("CREATE TRIGGER"))
    .map((chunk) => `${chunk}\nEND;`);
  const names = triggers.map((t) => t.match(/CREATE TRIGGER "([^"]+)"/)?.[1]).filter(Boolean);

  for (const name of names) await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}"`);
  await db.notification.deleteMany();
  await db.cronRun.deleteMany();
  await db.transaction.deleteMany();
  await db.payoutRequest.deleteMany();
  await db.order.deleteMany();
  await db.qrCheckoutItem.deleteMany();
  await db.listing.deleteMany();
  await db.qrCheckout.deleteMany();
  await db.cardCatalog.deleteMany();
  await db.wallet.deleteMany();
  await db.user.deleteMany();
  await db.store.deleteMany();
  await db.systemSettings.deleteMany();
  for (const sql of triggers) await db.$executeRawUnsafe(sql);
}

async function ledger(walletId: string, input: Omit<LedgerEntryInput, "walletId">) {
  await db.$transaction((tx) => postLedgerEntry(tx, { ...input, walletId }));
}

function demoClabe() {
  const first17 = "99958000000012345";
  return `${first17}${clabeCheckDigit(first17)}`;
}

async function main() {
  await resetDatabase();

  await db.systemSettings.create({
    data: { id: 1, usdToMxnRate: RATE, escrowFeeBps: ESCROW_BPS, qrFeeBps: QR_BPS, depositDeadlineHours: 72, pickupWindowHours: 168, qrCheckoutTtlMinutes: 30, minPayoutCents: mxn(200) },
  });

  const stores = {
    hobby: await db.store.create({ data: { slug: "hobby-quest", name: "Hobby Quest", zone: "Centro", address: "Av. Juárez 845, Centro, Monterrey", hours: "Lun–Sáb 12:00–21:00", accent: "#f59e0b" } }),
    goblin: await db.store.create({ data: { slug: "goblin-depot", name: "Goblin Depot", zone: "San Nicolás", address: "Av. Universidad 1210, San Nicolás de los Garza", hours: "Mar–Dom 13:00–22:00", accent: "#22c55e" } }),
    cumbres: await db.store.create({ data: { slug: "tienda-cumbres", name: "Tienda Cumbres", zone: "Cumbres", address: "Av. Paseo de los Leones 3300, Cumbres", hours: "Lun–Dom 11:00–21:00", accent: "#38bdf8" } }),
    tec: await db.store.create({ data: { slug: "tienda-zona-tec", name: "Tienda Zona Tec", zone: "Zona Tec", address: "Av. Eugenio Garza Sada 2501, Tecnológico", hours: "Lun–Sáb 10:00–22:00", accent: "#a78bfa" } }),
  };

  const mkUser = (data: { name: string; handle: string; role: "BUYER" | "SELLER" | "STORE_STAFF" | "SUPER_ADMIN"; tagline: string; avatarColor: string; storeId?: string }) =>
    db.user.create({ data: { ...data, wallet: { create: {} } }, include: { wallet: true } });

  const luis = await mkUser({ name: "Luis", handle: "luis", role: "SUPER_ADMIN", tagline: "Super Admin & Trader", avatarColor: "#f43f5e" });
  const carlos = await mkUser({ name: "Carlos", handle: "carlos", role: "SELLER", tagline: "Vendedor MTY", avatarColor: "#f59e0b" });
  const sofia = await mkUser({ name: "Sofía", handle: "sofia", role: "BUYER", tagline: "Compradora", avatarColor: "#38bdf8" });
  const staff = await mkUser({ name: "Staff Goblin Depot", handle: "staff-goblin", role: "STORE_STAFF", tagline: "Mostrador · Goblin Depot", avatarColor: "#22c55e", storeId: stores.goblin.id });
  const wallet = (u: typeof luis) => u.wallet!.id;

  const catalog: Record<string, Awaited<ReturnType<typeof db.cardCatalog.create>>> = {};
  for (const c of CARDS) {
    catalog[c.key] = await db.cardCatalog.create({
      data: {
        game: c.game,
        externalId: c.externalId,
        name: c.name,
        setCode: c.setCode,
        setName: c.setName,
        collectorNumber: c.num,
        rarity: c.rarity,
        imageUrl: c.img,
        refPriceUsdCents: c.usd ? Math.round(c.usd * 100) : null,
        refPriceFoilUsdCents: c.usdFoil ? Math.round(c.usdFoil * 100) : null,
        metadata: c.metadata,
      },
    });
  }

  type ListingSeed = {
    key: string;
    seller: typeof luis;
    language: "EN" | "ES" | "JP";
    condition: "NM" | "LP" | "MP";
    finish: "NORMAL" | "FOIL";
    store: keyof typeof stores;
    indexed?: number;
    quantity?: number;
    notes?: string;
    ageHours: number;
  };

  const ref = (key: string, finish: string) => {
    const c = catalog[key];
    return finish === "FOIL" ? (c.refPriceFoilUsdCents ?? Math.round((c.refPriceUsdCents ?? 0) * 1.6)) : (c.refPriceUsdCents ?? c.refPriceFoilUsdCents ?? 0);
  };

  const seeds: ListingSeed[] = [
    { key: "sol", seller: carlos, language: "EN", condition: "NM", finish: "NORMAL", store: "goblin", quantity: 4, ageHours: 20, notes: "Precio por pieza, tengo varias." },
    { key: "ring", seller: luis, language: "EN", condition: "NM", finish: "FOIL", store: "tec", indexed: 95, ageHours: 48, notes: "Sacada de sobre directo a funda." },
    { key: "ragavan", seller: carlos, language: "EN", condition: "LP", finish: "NORMAL", store: "hobby", indexed: 90, ageHours: 70 },
    { key: "bolt", seller: carlos, language: "ES", condition: "NM", finish: "FOIL", store: "goblin", quantity: 3, ageHours: 22 },
    { key: "rift", seller: luis, language: "EN", condition: "NM", finish: "NORMAL", store: "cumbres", ageHours: 96 },
    { key: "atraxa", seller: carlos, language: "ES", condition: "NM", finish: "FOIL", store: "tec", ageHours: 50 },
    { key: "bowmasters", seller: luis, language: "EN", condition: "LP", finish: "NORMAL", store: "goblin", ageHours: 120, notes: "Leve desgaste en esquinas." },
    { key: "dockside", seller: luis, language: "EN", condition: "NM", finish: "FOIL", store: "hobby", ageHours: 46 },
    { key: "swords", seller: carlos, language: "ES", condition: "LP", finish: "NORMAL", store: "goblin", quantity: 2, ageHours: 170 },
    { key: "seize", seller: carlos, language: "EN", condition: "NM", finish: "FOIL", store: "tec", ageHours: 72 },
    { key: "elves", seller: luis, language: "ES", condition: "NM", finish: "FOIL", store: "cumbres", quantity: 6, ageHours: 21 },
    { key: "counter", seller: carlos, language: "EN", condition: "NM", finish: "NORMAL", store: "hobby", quantity: 2, ageHours: 95 },
    { key: "umbreon", seller: luis, language: "EN", condition: "NM", finish: "FOIL", store: "tec", indexed: 100, ageHours: 30, notes: "Moonbreon. Revisión con lupa en tienda." },
    { key: "charizard", seller: carlos, language: "EN", condition: "LP", finish: "FOIL", store: "hobby", indexed: 85, ageHours: 60, notes: "Base Set unlimited, ligero whitening." },
    { key: "ash", seller: carlos, language: "EN", condition: "NM", finish: "FOIL", store: "goblin", quantity: 3, ageHours: 26 },
    { key: "luffy", seller: luis, language: "JP", condition: "NM", finish: "FOIL", store: "cumbres", indexed: 110, ageHours: 15 },
  ];

  const listingIds: Record<string, string> = {};
  for (const s of seeds) {
    const base = ref(s.key, s.finish);
    const priceCents = s.indexed ? indexedPriceCents(base, RATE, s.indexed) : usdCentsToMxnCents(base * CONDITION_FACTOR[s.condition], RATE);
    const listing = await db.listing.create({
      data: {
        sellerId: s.seller.id,
        catalogId: catalog[s.key].id,
        language: s.language,
        condition: s.condition,
        finish: s.finish,
        pricingMode: s.indexed ? "INDEXED_USD" : "FIXED_MXN",
        indexPct: s.indexed ?? 100,
        priceCents,
        quantity: s.quantity ?? 1,
        notes: s.notes,
        preferredStoreId: stores[s.store].id,
        createdAt: ago(s.ageHours),
      },
    });
    listingIds[s.key] = listing.id;
  }

  const sold = (key: string, seller: typeof luis, store: keyof typeof stores, condition: "NM" | "LP", finish: "NORMAL" | "FOIL", priceCents: number, ageHours: number) =>
    db.listing.create({
      data: {
        sellerId: seller.id,
        catalogId: catalog[key].id,
        language: "EN",
        condition,
        finish,
        priceCents,
        quantity: 0,
        status: "SOLD",
        preferredStoreId: stores[store].id,
        createdAt: ago(ageHours),
      },
    });

  const rhystic = await sold("rhystic", carlos, "goblin", "NM", "NORMAL", mxn(1250), 70);
  const sheoldred = await sold("sheoldred", luis, "goblin", "NM", "NORMAL", mxn(1800), 96);
  const tithe = await sold("tithe", carlos, "hobby", "LP", "NORMAL", mxn(980), 220);
  const blueEyes = await sold("blueeyes", carlos, "tec", "NM", "FOIL", mxn(1360), 100);
  const shanks = await sold("shanks", carlos, "goblin", "NM", "FOIL", mxn(100), 240);

  const order = (data: {
    code: string;
    listing: { id: string; priceCents: number };
    buyer: typeof luis;
    seller: typeof luis;
    store: keyof typeof stores;
    status: "ESCROW_HELD" | "READY_FOR_PICKUP" | "COMPLETED";
    depositCode: string;
    pickupCode: string;
    pickupPin: string;
    createdHoursAgo: number;
    depositedHoursAgo?: number;
    completedHoursAgo?: number;
  }) =>
    db.order.create({
      data: {
        code: data.code,
        listingId: data.listing.id,
        buyerId: data.buyer.id,
        sellerId: data.seller.id,
        storeId: stores[data.store].id,
        amountCents: data.listing.priceCents,
        feeRateBps: ESCROW_BPS,
        feeCents: feeFor(data.listing.priceCents, ESCROW_BPS),
        status: data.status,
        releaseReason: data.status === "COMPLETED" ? "PICKUP_PIN" : null,
        depositCode: data.depositCode,
        pickupCode: data.pickupCode,
        pickupPin: data.pickupPin,
        depositDueAt: new Date(ago(data.createdHoursAgo).getTime() + 72 * HOUR),
        createdAt: ago(data.createdHoursAgo),
        depositedAt: data.depositedHoursAgo !== undefined ? ago(data.depositedHoursAgo) : null,
        completedAt: data.completedHoursAgo !== undefined ? ago(data.completedHoursAgo) : null,
        pickedUpAt: data.completedHoursAgo !== undefined ? ago(data.completedHoursAgo) : null,
      },
    });

  const oRhystic = await order({ code: "TCG-R7H2K", listing: rhystic, buyer: sofia, seller: carlos, store: "goblin", status: "ESCROW_HELD", depositCode: "DEP-7Q4K2M", pickupCode: "RET-9X3PLA", pickupPin: "4821", createdHoursAgo: 5 });
  const oSheoldred = await order({ code: "TCG-S3LD9", listing: sheoldred, buyer: sofia, seller: luis, store: "goblin", status: "READY_FOR_PICKUP", depositCode: "DEP-5HN8WT", pickupCode: "RET-2MVQ7C", pickupPin: "1357", createdHoursAgo: 27, depositedHoursAgo: 20 });
  const oTithe = await order({ code: "TCG-T1TH3", listing: tithe, buyer: luis, seller: carlos, store: "hobby", status: "COMPLETED", depositCode: "DEP-K8ZQ4R", pickupCode: "RET-H6TN2P", pickupPin: "9024", createdHoursAgo: 192, depositedHoursAgo: 168, completedHoursAgo: 144 });
  const oBlueEyes = await order({ code: "TCG-BEWD7", listing: blueEyes, buyer: sofia, seller: carlos, store: "tec", status: "ESCROW_HELD", depositCode: "DEP-Y8B3XV", pickupCode: "RET-W4D2QE", pickupPin: "6250", createdHoursAgo: 80 });
  const oShanks = await order({ code: "TCG-SHNK1", listing: shanks, buyer: luis, seller: carlos, store: "goblin", status: "READY_FOR_PICKUP", depositCode: "DEP-P3RX8N", pickupCode: "RET-J7KM5S", pickupPin: "3086", createdHoursAgo: 230, depositedHoursAgo: 200 });

  const expired = await db.qrCheckout.create({
    data: {
      code: "MESA-EXP01",
      sellerId: luis.id,
      subtotalCents: (await db.listing.findUniqueOrThrow({ where: { id: listingIds.elves } })).priceCents,
      feeRateBps: QR_BPS,
      feeCents: 0,
      expiresAt: ago(1),
      createdAt: ago(1.5),
      items: { create: [{ listingId: listingIds.elves, priceCents: (await db.listing.findUniqueOrThrow({ where: { id: listingIds.elves } })).priceCents }] },
    },
  });
  await db.listing.update({ where: { id: listingIds.elves }, data: { lockedByCheckoutId: expired.id } });

  await ledger(wallet(luis), { amountCents: mxn(25000), type: "TOP_UP", description: "Saldo inicial de demo", createdAt: ago(240) });
  await ledger(wallet(carlos), { amountCents: mxn(3000), type: "TOP_UP", description: "Saldo inicial de demo", createdAt: ago(240) });
  await ledger(wallet(sofia), { amountCents: mxn(15000), type: "TOP_UP", description: "Saldo inicial de demo", createdAt: ago(240) });

  await ledger(wallet(luis), { amountCents: -tithe.priceCents, type: "ESCROW_HOLD", description: "Compra Smothering Tithe retenida en Escrow", orderId: oTithe.id, createdAt: ago(192) });
  await ledger(wallet(luis), { amountCents: -shanks.priceCents, type: "ESCROW_HOLD", description: "Compra Shanks retenida en Escrow", orderId: oShanks.id, createdAt: ago(230) });
  await ledger(wallet(carlos), { amountCents: tithe.priceCents - oTithe.feeCents, type: "SALE_PAYOUT", description: "Venta Smothering Tithe liberada (−6% comisión)", orderId: oTithe.id, createdAt: ago(144) });
  await ledger(wallet(sofia), { amountCents: -blueEyes.priceCents, type: "ESCROW_HOLD", description: "Compra Blue-Eyes White Dragon retenida en Escrow", orderId: oBlueEyes.id, createdAt: ago(80) });
  await ledger(wallet(sofia), { amountCents: -sheoldred.priceCents, type: "ESCROW_HOLD", description: "Compra Sheoldred, the Apocalypse retenida en Escrow", orderId: oSheoldred.id, createdAt: ago(27) });
  await ledger(wallet(sofia), { amountCents: -rhystic.priceCents, type: "ESCROW_HOLD", description: "Compra Rhystic Study retenida en Escrow", orderId: oRhystic.id, createdAt: ago(5) });

  const clabe = demoClabe();
  const payout = await db.payoutRequest.create({
    data: { userId: carlos.id, walletId: wallet(carlos), amountCents: mxn(1500), clabe, bankName: "Banco Demo (pruebas)", accountHolder: "Carlos (demo)", createdAt: ago(18) },
  });
  await ledger(wallet(carlos), { amountCents: -mxn(1500), type: "PAYOUT_HOLD", description: `Retiro solicitado a Banco Demo (pruebas) ···${clabe.slice(-4)}`, payoutRequestId: payout.id, createdAt: ago(18) });

  await db.notification.createMany({
    data: [
      { userId: carlos.id, event: "ORDER_PAID", title: "¡Vendiste una carta!", body: "Sofía compró Rhystic Study por $1,250. Deposítala en Goblin Depot antes de 72 h.", href: `/pedidos/${oRhystic.id}`, deliveries: { inApp: { status: "sent" } }, createdAt: ago(5) },
      { userId: sofia.id, event: "ORDER_DEPOSITED", title: "¡Tu carta está lista para recoger!", body: "Sheoldred, the Apocalypse ya está en Goblin Depot. Lleva tu QR de retiro y tu PIN.", href: `/pedidos/${oSheoldred.id}`, deliveries: { inApp: { status: "sent" } }, createdAt: ago(20) },
    ],
  });

  const [users, activeListings, orders, catalogSize] = await Promise.all([
    db.user.count(),
    db.listing.count({ where: { status: "ACTIVE" } }),
    db.order.count(),
    db.cardCatalog.count(),
  ]);
  console.log(`Seed listo → usuarios: ${users}, catálogo: ${catalogSize}, publicaciones activas: ${activeListings}, órdenes: ${orders}`);
  console.log(`Staff demo: ${staff.name}. Escenarios para el cron: TCG-BEWD7 (sin depósito >72 h), TCG-SHNK1 (en tienda >7 días), MESA-EXP01 (QR vencido).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
