/* The sync, kept by one window in the room at a time: the GM's when the GM is there, otherwise
   one player's window that every window agrees on. Tokens linked to the tools follow them,
   and the tools follow the tokens. */
import OBR, { Item, isImage } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";
import menuIcon from "../menuIcon";
import { getPluginMetadata, readNumberFromObject } from "../metadataHelpers/metadataHelpers";
import { HEALTH_METADATA_ID, MAX_HEALTH_METADATA_ID, TEMP_HEALTH_METADATA_ID, ARMOR_CLASS_METADATA_ID } from "../metadataHelpers/itemMetadataIds";
import { LINK_KEY, LEDGER_KEY, Link, Stats, recordPath, statsFromRecord, updatesFromStats, decide, sameStats, isWriter } from "./core";
import { startPresence, alive, onPresence } from "./presence";
import { watch, write } from "./ledger";
import { startWeather, stopWeather, weatherItems, weatherScene, createBowMenu, createAreaMenu, PLACE_KEY } from "./weather";

const BUBBLES = getPluginId("metadata");
const NAME = getPluginId("name");
const last = new Map<string, Stats>();        // token id -> stats both sides last agreed on
const tools = new Map<string, Stats | null>(); // record path -> stats as the tools hold them
const watching = new Map<string, () => void>(); // record path -> unsubscribe
let root = "tools";

const linkOf = (item: Item): Link | null => {
  const l = item.metadata[LINK_KEY] as Link | undefined;
  return l && l.id && (l.kind === "pc" || l.kind === "card" || l.kind === "ship") ? l : null;   // enemy-deck tokens keep their own hit points
};
const names = new Map<string, string>();   // record path -> the name the tools give it
const tokenStats = (item: Item): Stats => {
  const m = getPluginMetadata(item.metadata);
  return { hp: readNumberFromObject(m, HEALTH_METADATA_ID), max: readNumberFromObject(m, MAX_HEALTH_METADATA_ID), temp: readNumberFromObject(m, TEMP_HEALTH_METADATA_ID), ac: readNumberFromObject(m, ARMOR_CLASS_METADATA_ID) };
};

async function putOnToken(id: string, s: Stats) {
  await OBR.scene.items.updateItems([id], items => {
    for (const it of items) {
      const m = (it.metadata[BUBBLES] || {}) as Record<string, unknown>;
      it.metadata[BUBBLES] = { ...m, [HEALTH_METADATA_ID]: s.hp, [MAX_HEALTH_METADATA_ID]: s.max, [TEMP_HEALTH_METADATA_ID]: s.temp, [ARMOR_CLASS_METADATA_ID]: s.ac };
    }
  });
}

async function reconcile(item: Item) {
  const l = linkOf(item); if (!l) return;
  const path = recordPath(root, l);
  if (!tools.has(path)) return;               // still waiting for the ledger
  const t = tools.get(path) ?? null;
  const tok = tokenStats(item);
  const d = decide(last.get(item.id) ?? null, tok, t);
  last.set(item.id, d.agreed);
  if (d.toTools && t) {
    const u = updatesFromStats(l.kind, t, d.agreed);
    if (Object.keys(u).length) { tools.set(path, { ...t, ...d.agreed, max: t.max }); await write(path, u).catch(e => console.error("[Oceana Bubbles] write", e)); }
  }
  if (d.toToken && !sameStats(tok, d.toToken)) await putOnToken(item.id, d.toToken);
  // The token's name follows the character, card or ship it's linked to
  const nm = names.get(path);
  if (nm && (item.metadata[NAME] !== nm || item.name !== nm)) await OBR.scene.items.updateItems([item.id], xs => { for (const x of xs) { x.metadata[NAME] = nm; x.name = nm; } });
}

async function linkedItems() { return (await OBR.scene.items.getItems(it => isImage(it) && !!linkOf(it as Item))) as Item[]; }

async function refreshWatches() {
  const items = await linkedItems();
  const need = new Set(items.map(it => recordPath(root, linkOf(it)!)));
  for (const [p, off] of watching) if (!need.has(p)) { off(); watching.delete(p); tools.delete(p); }
  for (const p of need) if (!watching.has(p)) {
    const kind = (items.map(linkOf).find(l => l && recordPath(root, l) === p) as Link).kind;
    watching.set(p, watch(p, async rec => {
      tools.set(p, statsFromRecord(kind, rec));
      if (rec && typeof rec.name === "string" && rec.name.trim()) names.set(p, rec.name.trim());
      for (const it of await linkedItems()) if (recordPath(root, linkOf(it)!) === p) await reconcile(it);
    }));
  }
}

function stopAll() { for (const off of watching.values()) off(); watching.clear(); tools.clear(); last.clear(); stopWeather(); }

let writer = false, hooked = false;
async function amWriter() {
  const me = { id: await OBR.player.getConnectionId(), role: await OBR.player.getRole() };
  await startPresence();
  const others = (await OBR.party.getPlayers()).filter(p => alive(p.connectionId)).map(p => ({ id: p.connectionId, role: p.role }));
  return isWriter(me, others);
}
async function startWriting() {
  const meta = await OBR.room.getMetadata();
  root = meta[LEDGER_KEY] === "tools-test" ? "tools-test" : "tools";
  await refreshWatches();
  await startWeather(root);
}
async function elect() {
  if (!(await OBR.scene.isReady())) return;
  const now = await amWriter();
  if (now === writer) return;
  writer = now;
  if (writer) await startWriting(); else stopAll();
}

export default async function startOceanaSync() {
  const go = async () => {
    if ((await OBR.player.getRole()) === "GM") { createLinkMenu(); createBowMenu(); createAreaMenu(); }
    await elect();
    if (hooked) return;
    hooked = true;
    OBR.party.onChange(() => { elect(); });
    onPresence(() => { elect(); });
    OBR.player.onChange(() => { elect(); });
    OBR.scene.items.onChange(async items => {
      if (!writer) return;
      await refreshWatches();
      for (const it of items) if (isImage(it) && linkOf(it)) await reconcile(it);
      await weatherItems(items as Item[]);
    });
    OBR.scene.onMetadataChange(async m => { if (writer && m[PLACE_KEY] !== undefined) await weatherScene(); });
    OBR.room.onMetadataChange(async m => {
      if (!writer) return;
      const r = m[LEDGER_KEY] === "tools-test" ? "tools-test" : "tools";
      if (r !== root) { root = r; stopAll(); await refreshWatches(); await startWeather(root); }
    });
  };
  OBR.scene.onReadyChange(ready => { if (ready) go(); else { writer = false; stopAll(); } });
  if (await OBR.scene.isReady()) go();
}

function createLinkMenu() {
  OBR.contextMenu.create({
    id: getPluginId("oceana-link"),
    icons: [{
      icon: menuIcon,
      label: "Link to the Ship's Tools",
      filter: { every: [{ key: "type", value: "IMAGE" }, { key: "layer", value: "CHARACTER", coordinator: "||" }, { key: "layer", value: "MOUNT" }], roles: ["GM"], max: 1 },
    }],
    embed: { url: `${import.meta.env.BASE_URL}src/oceana/link.html`, height: 320 },
  });
}
