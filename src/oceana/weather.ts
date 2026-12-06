/* The weather, kept the same in the Keeper's Screen and in Owlbear Rodeo's own Weather extension.
   The tools hold it per ship and port (data/places/{id}/wx: temp, sky, lvl, wind, dir); the Weather
   extension keeps it on each map or fog item it covers, under "rodeo.owlbear.weather/weather" as
   { type: "RAIN" | "SNOW" | "CLOUD" | ..., density: 1-4, speed: 1-4, direction: {x, y} }, where the
   direction is the way the weather moves (NORTH is y: 1), and the tools say the same.
   This scene shows one place: the one the Keeper picks in the tracker, or else wherever the party is.
   Every weather area in the scene follows that place's weather, and a change made in Owlbear's weather
   menu goes back to the tools. A clear sky lifts the weather off the areas but remembers them, so the
   next rain falls in the same places.
   Ships steer by their tokens: once the Keeper has "Set the bow" (the token turned so the bow points up
   the map), the token's turn says whether she runs with the wind, against it, or across it. */
import OBR, { Item, isImage } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";
import menuIcon from "../menuIcon";
import { watch, read, write } from "./ledger";
import { LINK_KEY, Link } from "./core";

export const WX_KEY = "rodeo.owlbear.weather/weather";
const AREA_KEY = "com.oceana-tools/wxArea";
export const PLACE_KEY = "com.oceana-tools/place";
const BOW_KEY = "com.oceana-tools/bow";
const OWN_KEY = "com.oceana-tools/wxOwn";   // a weather area the Keeper keeps out of the sync

import { toOwl, fromOwl, facingOf, Wx, Owl } from "./wxmath";

let root = "tools", places: Record<string, any> = {}, people: Record<string, any> = {};
let offs: (() => void)[] = [], lastSent = "", running = false;
let seen: Record<string, string> = {};       // place id -> its weather as last seen, to tell which one changed
let sky = "";                                // the scene's weather (the tools' words) as last set

const WX_FIELDS = ["temp", "sky", "lvl", "wind", "dir"] as const;
const wxKey = (w: Wx) => JSON.stringify(WX_FIELDS.map(k => w[k] || ""));
const sameWx = (a: Wx, b: Wx) => (["sky", "lvl", "wind", "dir"] as const).every(k => (a[k] || "") === (b[k] || "") || (k !== "sky" && (a.sky === "clear" || b.sky === "clear")));
/* A weather area the sync looks after: a map or fog item with weather on it (or remembered for a clear
   sky), unless the Keeper has set it to keep its own. */
const areaOf = (it: Item) => (it.layer === "MAP" || it.layer === "FOG") && (!!it.metadata[WX_KEY] || !!it.metadata[AREA_KEY]) && !it.metadata[OWN_KEY];

/* The places this map shows: every ship whose token is on it, and the Keeper's pick in the tracker; with
   none of those, wherever the characters are. They all share one sky. The first is the one to follow
   when nothing has just changed. */
async function scenePlaces(): Promise<string[]> {
  const out: string[] = [];
  const m = await OBR.scene.getMetadata(); const picked = m[PLACE_KEY] as string | undefined;
  if (picked && places[picked]) out.push(picked);
  for (const it of await OBR.scene.items.getItems() as Item[]) { const l = it.metadata[LINK_KEY] as Link | undefined; if (l && l.kind === "ship" && places[l.id] && !out.includes(l.id)) out.push(l.id); }
  if (!out.length) {
    const count: Record<string, number> = {};
    for (const p of Object.values(people)) if (p && p.link && p.link.type === "pc" && p.place) count[p.place] = (count[p.place] || 0) + 1;
    const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    if (best) out.push(best[0]);
  }
  return out;
}

/* One weather onto every weather area in the scene. */
async function paint(w: Wx) {
  const owl = toOwl(w), key = JSON.stringify(owl);
  const areas = await OBR.scene.items.getItems(areaOf as any) as Item[];
  if (!areas.length) return;
  if (areas.every(a => JSON.stringify(a.metadata[WX_KEY] ?? null) === key)) { lastSent = key; return; }
  lastSent = key;
  await OBR.scene.items.updateItems(areas.map(a => a.id), xs => {
    for (const x of xs) { x.metadata[AREA_KEY] = true; if (owl) x.metadata[WX_KEY] = { ...(x.metadata[WX_KEY] as object || {}), ...owl }; else delete x.metadata[WX_KEY]; }
  });
}
/* The same weather for every place on the map (each written as its own record). */
async function share(w: Wx, pids: string[], fields: readonly string[] = WX_FIELDS) {
  for (const pid of pids) {
    const cur: Wx = (places[pid] && places[pid].wx) || {}, u: Record<string, unknown> = {};
    for (const k of fields) { const v = (w as any)[k]; if (v != null && (cur as any)[k] !== v) u["wx/" + k] = v; }
    if (!Object.keys(u).length) continue;
    seen[pid] = wxKey({ ...cur, ...w });
    // Records are written with their revision raised, so the tools take the change as one to reckon with
    await write(`${root}/data/places/${pid}`, u).catch(e => console.error("[Oceana Bubbles] weather", e));
    if (w.wind && places[pid] && places[pid].kind === "ship" && w.wind !== cur.wind) await write(`${root}/data/rounds/${pid}`, { wind: w.wind }).catch(() => { });
  }
}

/* The tools changed: whichever place on the map changed last sets the sky for the map and for the rest. */
async function fromTools() {
  const pids = await scenePlaces(); if (!pids.length) return;
  const changed = pids.find(pid => seen[pid] !== undefined && seen[pid] !== wxKey((places[pid] || {}).wx || {}));
  for (const pid of Object.keys(places)) seen[pid] = wxKey((places[pid] || {}).wx || {});
  const lead = changed || pids[0], w: Wx = (places[lead] && places[lead].wx) || {};
  sky = wxKey(w);
  await paint(w);
  if (changed) await share(w, pids.filter(p => p !== lead));
}

/* A change made in Owlbear's weather menu goes to every place on the map. */
async function fromScene(items: Item[]) {
  const areas = items.filter(areaOf); if (!areas.length) return;
  const raw = (areas.find(a => a.metadata[WX_KEY])?.metadata[WX_KEY] as Owl) || null;
  if (JSON.stringify(raw) === lastSent) return;            // our own change coming back
  const o = fromOwl(raw); if (!o) return;
  const pids = await scenePlaces(); if (!pids.length) return;
  const cur: Wx = (places[pids[0]] && places[pids[0]].wx) || {};
  lastSent = JSON.stringify(raw);
  if (pids.every(pid => { const c: Wx = (places[pid] && places[pid].wx) || {}; return sameWx(c, o) && (c.sky || "clear") === o.sky; })) return;
  await share({ ...cur, ...o }, pids, ["sky", "lvl", "wind", "dir"]);
}

/* Ships: the token's turn, less the bow, against the wind where she is. */
async function steer(items: Item[]) {
  for (const it of items) {
    const l = it.metadata[LINK_KEY] as Link | undefined; if (!l || l.kind !== "ship" || !isImage(it)) continue;
    const bow = it.metadata[BOW_KEY]; if (typeof bow !== "number") continue;
    const pl = places[l.id]; if (!pl) continue;
    const w: Wx = pl.wx || {}; if (!w.dir || w.wind === "dead") continue;
    const heading = (((it.rotation || 0) - bow) % 360 + 360) % 360;
    const f = facingOf(heading, w.dir);
    const was = await read(`${root}/data/rounds/${l.id}/facing`);
    if (was !== f) await write(`${root}/data/rounds/${l.id}`, { facing: f }).catch(e => console.error("[Oceana Bubbles] steer", e));
  }
}

export async function startWeather(ledgerRoot: string) {
  stopWeather(); root = ledgerRoot; running = true;
  seen = {};
  offs.push(watch(`${root}/data/places`, async v => { places = v || {}; if (running) { await fromTools(); await steer(await OBR.scene.items.getItems() as Item[]); } }));
  offs.push(watch(`${root}/data/people`, async v => { people = v || {}; if (running) await fromTools(); }));
}
export function stopWeather() { running = false; for (const f of offs) f(); offs = []; }
/* Items changed: a weather area edited in Owlbear, or a ship turned. */
export async function weatherItems(items: Item[]) {
  if (!running) return;
  // a ship sailing onto the map takes the map's weather
  const pids = await scenePlaces(), known = new Set(Object.keys(onMap));
  for (const pid of pids) if (!known.has(pid) && sky && Object.keys(onMap).length) { const w = JSON.parse(sky); await share(Object.fromEntries(WX_FIELDS.map((k, i) => [k, w[i] || undefined])) as Wx, [pid]); }
  onMap = Object.fromEntries(pids.map(p => [p, true]));
  await fromScene(items); await steer(items);
}
let onMap: Record<string, boolean> = {};
export async function weatherScene() { if (running) await fromTools(); }

/* The Keeper's menu on a weather area: keep its own weather, or follow the tools again. */
export function createAreaMenu() {
  const isArea = [{ key: "layer", value: "MAP", coordinator: "||" }, { key: "layer", value: "FOG" }] as any[];
  OBR.contextMenu.create({
    id: getPluginId("oceana-wx-own"),
    icons: [{ icon: menuIcon, label: "Weather: keep its own", filter: { every: [...isArea, { key: ["metadata", WX_KEY], value: undefined, operator: "!=" }, { key: ["metadata", OWN_KEY], value: undefined }], roles: ["GM"] } }],
    async onClick(ctx) { await OBR.scene.items.updateItems(ctx.items, xs => { for (const x of xs) x.metadata[OWN_KEY] = true; }); OBR.notification.show("This weather is its own now; the Ship's Tools leave it be."); },
  });
  OBR.contextMenu.create({
    id: getPluginId("oceana-wx-follow"),
    icons: [{ icon: menuIcon, label: "Weather: follow the Ship's Tools", filter: { every: [...isArea, { key: ["metadata", OWN_KEY], value: undefined, operator: "!=" }], roles: ["GM"] } }],
    async onClick(ctx) { await OBR.scene.items.updateItems(ctx.items, xs => { for (const x of xs) delete x.metadata[OWN_KEY]; }); await weatherScene(); },
  });
}
/* The Keeper's menu on a ship token: set the bow (turn the token so the bow points up the map first). */
export function createBowMenu() {
  OBR.contextMenu.create({
    id: getPluginId("oceana-bow"),
    icons: [{ icon: menuIcon, label: "Set the bow (bow pointing up the map now)", filter: { every: [{ key: "type", value: "IMAGE" }, { key: ["metadata", LINK_KEY, "kind"], value: "ship" }], roles: ["GM"], max: 1 } }],
    async onClick(ctx) { await OBR.scene.items.updateItems(ctx.items, xs => { for (const x of xs) x.metadata[BOW_KEY] = x.rotation || 0; }); OBR.notification.show("The bow is set. Turn the token to steer; Ship Actions follows."); },
  });
}
