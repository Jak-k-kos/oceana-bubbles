/* The tracker's dealings with Owlbear and the tools: reading tokens, working out bonuses, and keeping
   the weather and the ships' Command bonus in view. Used by the tracker window and the GM's background. */
import OBR, { Item, isImage } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";
import { getPluginMetadata, readNumberFromObject, readBooleanFromObject } from "../metadataHelpers/metadataHelpers";
import { HEALTH_METADATA_ID, MAX_HEALTH_METADATA_ID, ARMOR_CLASS_METADATA_ID, HIDE_METADATA_ID } from "../metadataHelpers/itemMetadataIds";
import { getName } from "../metadataHelpers/nameHelpers";
import { LINK_KEY, LEDGER_KEY, Link } from "./core";
import { COMBAT_KEY, FOE_KEY, INIT_KEY, Combat, Ent, Wx, Row, Foe, fresh, rows, fightingOn } from "./combat";
import { watch, read } from "./ledger";

export const BUBBLES = getPluginId("metadata");
export const linkOf = (it: Item): Link | null => { const l = it.metadata[LINK_KEY] as Link | undefined; return l && l.kind && l.id ? l : null; };
export const foeOf = (it: Item): Foe => (it.metadata[FOE_KEY] as Foe) || {};
export function tok(it: Item) {
  const m = getPluginMetadata(it.metadata);
  return { name: getName(it, true) || it.name, hp: readNumberFromObject(m, HEALTH_METADATA_ID), max: readNumberFromObject(m, MAX_HEALTH_METADATA_ID), ac: readNumberFromObject(m, ARMOR_CLASS_METADATA_ID), hide: readBooleanFromObject(m, HIDE_METADATA_ID), link: linkOf(it), bon: typeof it.metadata[INIT_KEY] === "number" ? (it.metadata[INIT_KEY] as number) : null, visible: it.visible };
}
export const isToken = (it: Item) => isImage(it) && (it.layer === "CHARACTER" || it.layer === "MOUNT");

export async function ledgerRoot() { const m = await OBR.room.getMetadata(); return m[LEDGER_KEY] === "tools-test" ? "tools-test" : "tools"; }
export async function getCombat(): Promise<Combat> { const m = await OBR.room.getMetadata(); const c = m[COMBAT_KEY] as Combat | undefined; return c && c.ents ? c : fresh(); }
export async function setCombat(c: Combat) { await OBR.room.setMetadata({ [COMBAT_KEY]: c }); }

const mod = (s: unknown) => Math.floor(((Number(s) || 10) - 10) / 2);
/* A token's initiative bonus and Dex (for ties), from what it's linked to; else its own bonus in the bubbles. */
export async function bonusFor(it: Item, root: string): Promise<{ bon: number; dex: number; ship: boolean; friendly: boolean }> {
  const t = tok(it), l = t.link;
  try {
    if (l && l.kind === "pc") { const s = await read(`${root}/data/sheets/${l.id}`) || {}; const d = mod((s.scores || {}).dex); return { bon: t.bon ?? d + (Number((s.misc || {}).init) || 0), dex: (s.scores || {}).dex || 10, ship: false, friendly: true }; }
    if (l && l.kind === "card") { const c = await read(`${root}/data/cards/${l.id}`) || {}; const d = mod((c.scores || {}).dex); return { bon: t.bon ?? d, dex: (c.scores || {}).dex || 10, ship: false, friendly: true }; }
    if (l && l.kind === "ship") { const p = await read(`${root}/data/places/${l.id}`) || {}; return { bon: t.bon ?? (Number((p.stats || {}).init) || 0), dex: 10, ship: true, friendly: true }; }
    if (l && (l.kind as string) === "enemy") { const e = await read(`${root}/data/enemies/${l.id}`) || {}; const sh = e.kind === "ship"; return { bon: t.bon ?? (Number(sh ? (e.ship || {}).init : e.init) || 0), dex: 10 + 2 * (Number(e.init) || 0), ship: sh, friendly: false }; }
  } catch (e) { console.error("[Oceana tracker]", e); }
  return { bon: t.bon ?? 0, dex: 10 + 2 * (t.bon ?? 0), ship: false, friendly: !t.hide };
}
export async function entFor(it: Item, root: string): Promise<Ent> {
  const t = tok(it), b = await bonusFor(it, root);
  return { id: it.id, n: t.name, ship: b.ship, init: null, bon: b.bon, dex: b.dex, pl: !t.hide && !(t.link && (t.link.kind as string) === "enemy"), fr: b.friendly, cmd: 0 };
}

/* What the tools add: the weather in play and each ship's Command bonus from the Ship Actions page. */
export class Feed {
  wx: Wx[] = []; cmdByPlace: Record<string, number> = {}; root = "tools"; offs: (() => void)[] = []; onChange: () => void;
  constructor(onChange: () => void) { this.onChange = onChange; }
  async start() {
    this.stop(); this.root = await ledgerRoot(); this.wx = []; this.cmdByPlace = {};
    this.offs.push(watch(`${this.root}/data/screen/env`, (v: any) => {
      const out: Wx[] = [];
      for (const [id, e] of Object.entries(v || {})) {
        const env = e as any; if (!env || typeof env !== "object" || !env.on) continue;
        (env.rows || []).forEach((r: any, i: number) => { if (r && r.count != null) out.push({ id: id + "-" + i, n: `${r.name} (${env.name})`, count: +r.count, phase: r.phase === "character" ? "c" : "s", text: r.text || "" }); });
      }
      this.wx = out; this.onChange();
    }));
    this.offs.push(watch(`${this.root}/data/rounds`, (v: any) => {
      const m: Record<string, number> = {};
      for (const [pid, r] of Object.entries(v || {})) m[pid] = Number((r as any)?.cmdTotal) || 0;
      this.cmdByPlace = m; this.onChange();
    }));
  }
  stop() { for (const f of this.offs) f(); this.offs = []; }
}
/* Everyone in order, with ships' Command and downed foes worked out from the tokens on the map. */
export async function orderNow(c: Combat, feed: Feed): Promise<{ all: Row[]; items: Map<string, Item> }> {
  const items = new Map((await OBR.scene.items.getItems(Object.keys(c.ents || {}))).map(i => [i.id, i]));
  const cmd: Record<string, number> = {}, down = new Set<string>();
  for (const [id, e] of Object.entries(c.ents || {})) {
    const it = items.get(id); if (!it) { if (e) e.gone = true; continue; }
    const t = tok(it);
    if (t.link && t.link.kind === "ship") cmd[id] = feed.cmdByPlace[t.link.id] || 0;
    const foe = foeOf(it);
    if (e && !e.pl && !e.fr && t.max > 0 && t.hp <= 0 && !fightingOn(foe)) down.add(id);
    if (foe.state === "dead") down.add(id);
  }
  return { all: rows(c, feed.wx, { cmd, down }), items };
}
export const PROMPT_ID = getPluginId("oceana-prompt");
export const TRACKER_ID = getPluginId("oceana-tracker");
export async function openTracker() {
  const w = await OBR.viewport.getWidth();
  await OBR.popover.open({ id: TRACKER_ID, url: `${import.meta.env.BASE_URL}src/oceana/tracker.html`, width: 380, height: 620, anchorReference: "POSITION", anchorPosition: { left: w - 16, top: 70 }, anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" }, transformOrigin: { horizontal: "RIGHT", vertical: "TOP" }, disableClickAway: true });
}
export async function openPrompt(q: string, height = 220) {
  const w = await OBR.viewport.getWidth(), h = await OBR.viewport.getHeight();
  await OBR.popover.open({ id: PROMPT_ID, url: `${import.meta.env.BASE_URL}src/oceana/prompt.html?${q}`, width: Math.min(440, w - 40), height: Math.max(180, Math.min(height, h - 140)), anchorReference: "POSITION", anchorPosition: { left: w / 2, top: 80 }, anchorOrigin: { horizontal: "CENTER", vertical: "TOP" }, transformOrigin: { horizontal: "CENTER", vertical: "TOP" }, disableClickAway: true });
}
