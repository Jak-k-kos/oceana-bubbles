/* The weather, kept the same in the Keeper's Screen and in Owlbear Rodeo's own Weather extension.
   The tools hold it per ship and port (data/places/{id}/wx: temp, sky, lvl, wind, dir); the Weather
   extension keeps it on each map or fog item it covers, under "rodeo.owlbear.weather/weather" as
   { type: "RAIN" | "SNOW" | "CLOUD" | ..., density: 1-4, speed: 1-4, direction: {x, y} }, where the
   direction is the way the weather moves (NORTH is y: 1).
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

import { toOwl, fromOwl, facingOf, Wx, Owl } from "./wxmath";

let root = "tools", places: Record<string, any> = {}, people: Record<string, any> = {};
let offs: (() => void)[] = [], lastSent = "", running = false;

const sameWx = (a: Wx, b: Wx) => (["sky", "lvl", "wind", "dir"] as const).every(k => (a[k] || "") === (b[k] || "") || (k !== "sky" && (a.sky === "clear" || b.sky === "clear")));
const areaOf = (it: Item) => (it.layer === "MAP" || it.layer === "FOG") && (!!it.metadata[WX_KEY] || !!it.metadata[AREA_KEY]);

/* The place this scene shows: the Keeper's pick, else where the characters are. */
async function scenePlace(): Promise<string | null> {
  const m = await OBR.scene.getMetadata(); const picked = m[PLACE_KEY] as string | undefined;
  if (picked && places[picked]) return picked;
  const count: Record<string, number> = {};
  for (const p of Object.values(people)) if (p && p.link && p.link.type === "pc" && p.place) count[p.place] = (count[p.place] || 0) + 1;
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

/* The tools' weather onto every weather area in the scene. */
async function applyToScene() {
  const pid = await scenePlace(); if (!pid) return;
  const w: Wx = (places[pid] && places[pid].wx) || {};
  const owl = toOwl(w), key = JSON.stringify(owl);
  const areas = await OBR.scene.items.getItems(areaOf as any) as Item[];
  if (!areas.length) return;
  const now = areas.map(a => JSON.stringify(a.metadata[WX_KEY] ?? null));
  if (now.every(n => n === key)) { lastSent = key; return; }
  lastSent = key;
  await OBR.scene.items.updateItems(areas.map(a => a.id), xs => {
    for (const x of xs) { x.metadata[AREA_KEY] = true; if (owl) x.metadata[WX_KEY] = { ...(x.metadata[WX_KEY] as object || {}), ...owl }; else delete x.metadata[WX_KEY]; }
  });
}

/* A change made in Owlbear's weather menu goes back to the tools. */
async function fromScene(items: Item[]) {
  const areas = items.filter(areaOf); if (!areas.length) return;
  const pid = await scenePlace(); if (!pid) return;
  const raw = (areas.find(a => a.metadata[WX_KEY])?.metadata[WX_KEY] as Owl) || null;
  if (JSON.stringify(raw) === lastSent) return;            // our own change coming back
  const o = fromOwl(raw); if (!o) return;
  const cur: Wx = (places[pid] && places[pid].wx) || {};
  if (sameWx(cur, o) && (cur.sky || "clear") === o.sky) return;
  const u: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) u["wx/" + k] = v;
  lastSent = JSON.stringify(raw);
  // Records are written with their revision raised, so the tools take the change as one to reckon with
  await write(`${root}/data/places/${pid}`, u).catch(e => console.error("[Oceana Bubbles] weather", e));
  if (o.wind && places[pid] && places[pid].kind === "ship") await write(`${root}/data/rounds/${pid}`, { wind: o.wind }).catch(() => { });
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
  offs.push(watch(`${root}/data/places`, async v => { places = v || {}; if (running) { await applyToScene(); await steer(await OBR.scene.items.getItems() as Item[]); } }));
  offs.push(watch(`${root}/data/people`, async v => { people = v || {}; if (running) await applyToScene(); }));
}
export function stopWeather() { running = false; for (const f of offs) f(); offs = []; }
/* Items changed: a weather area edited in Owlbear, or a ship turned. */
export async function weatherItems(items: Item[]) { if (!running) return; await fromScene(items); await steer(items); }
export async function weatherScene() { if (running) await applyToScene(); }

/* The Keeper's menu on a ship token: set the bow (turn the token so the bow points up the map first). */
export function createBowMenu() {
  OBR.contextMenu.create({
    id: getPluginId("oceana-bow"),
    icons: [{ icon: menuIcon, label: "Set the bow (bow pointing up the map now)", filter: { every: [{ key: "type", value: "IMAGE" }, { key: ["metadata", LINK_KEY, "kind"], value: "ship" }], roles: ["GM"], max: 1 } }],
    async onClick(ctx) { await OBR.scene.items.updateItems(ctx.items, xs => { for (const x of xs) x.metadata[BOW_KEY] = x.rotation || 0; }); OBR.notification.show("The bow is set. Turn the token to steer; Ship Actions follows."); },
  });
}
