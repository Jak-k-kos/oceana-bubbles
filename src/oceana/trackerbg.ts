/* The tracker's background work, in every window. The GM's window keeps the fight: it takes the players'
   rolls and "End my turn", answers Next from the Keeper's Screen, counts effects down each round, mirrors
   the order to the tools, and tells the players whose turn it is. A player's window shows those pop-ups. */
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";
import menuIcon from "../menuIcon";
import { COMBAT_KEY, CH, Combat, Row, fresh, advance, upNext, tickFoe, tickSheetFx, fmtInit, FOE_KEY } from "./combat";
import { Feed, getCombat, setCombat, orderNow, tok, foeOf, linkOf, openPrompt, entFor, ledgerRoot } from "./fight";
import { startPresence, alive, onPresence } from "./presence";
import { watch, read, write, putMany, logLine } from "./ledger";
import { isWriter, LEDGER_KEY } from "./core";

let prev: Combat = fresh(), feed: Feed | null = null, gm = false, lastReq = 0, hooked = false, reqOff: (() => void) | null = null, ledger = "";

export async function nextTurn() {
  if (!feed) return;
  const c = await getCombat(); if (!c.on) return;
  const { all } = await orderNow(c, feed);
  await setCombat(advance(c, all).c);
}

async function mirror(c: Combat) {
  if (!feed) return;
  const root = feed.root;
  if (!c.on) { await putMany({ [`${root}/data/combat/on`]: false, [`${root}/data/combat/order`]: null, [`${root}/data/combat/round`]: null }).catch(() => { }); return; }
  const { all } = await orderNow(c, feed);
  const { items } = await orderNow(c, feed);
  const order = all.filter(r => r.kind === "wx" || !r.ent?.gone).map(r => {
    const it = r.kind === "ent" ? items.get(r.key) : undefined, t = it ? tok(it) : null, foe = t && t.link && (t.link.kind as string) === "enemy";
    return { n: r.n, i: r.total == null ? null : Math.round(r.total), k: r.kind === "wx" ? "wx" : r.phase === "s" ? "ship" : "c", p: r.phase, cur: r.key === c.cur || null, held: r.ent?.held || null, down: r.skip && !r.ent?.held || null, card: foe ? t!.link!.id : null, hp: foe ? t!.hp : null, max: foe ? t!.max : null };
  });
  await putMany({ [`${root}/data/combat/on`]: true, [`${root}/data/combat/round`]: c.round, [`${root}/data/combat/phase`]: c.phase, [`${root}/data/combat/order`]: order }).catch(e => console.error("[Oceana tracker] mirror", e));
}

async function announce(c: Combat) {
  if (!feed || !c.cur) return;
  const { all, items } = await orderNow(c, feed);
  const row = all.find(r => r.key === c.cur); if (!row) return;
  if (row.kind === "wx") { OBR.notification.show(`Count ${row.total}: ${row.n}. ${row.wx?.text || ""}`.slice(0, 240)); return; }
  const it = items.get(row.key); if (!it || it.visible === false) return;      // a hidden token is never announced
  const nx = upNext(c, all), nIt = nx && nx.kind === "ent" ? items.get(nx.key) : null;
  const nextName = nx && nx.kind === "ent" && nIt && nIt.visible !== false ? nx.n : "";
  if (row.fr || row.pl) OBR.broadcast.sendMessage(CH, { t: "turn", id: row.key, n: row.n, next: nextName, ship: row.phase === "s" }, { destination: "REMOTE" });
}

/* A new round: round-counted effects on PC sheets and on foes count down. */
async function tickRound(c: Combat) {
  if (!feed) return;
  const root = feed.root, items = await OBR.scene.items.getItems(Object.keys(c.ents));
  const notes: string[] = [];
  for (const it of items) {
    const l = linkOf(it);
    if (l && l.kind === "pc") {
      const path = `${root}/data/sheets/${l.id}`, s = await read(path); if (!s) continue;
      const t = tickSheetFx(s.effects || {});
      if (Object.keys(t.set).length) await write(path, t.set);
      if (t.ended.length) notes.push(`${s.name}: ${t.ended.join(", ")} ended.`);
      if (t.deadman) {
        const people = (await read(`${root}/data/people`)) || {};
        const pe = Object.entries(people).find(([, p]: any) => p && p.link && p.link.type === "pc" && p.link.id === l.id) as [string, any] | undefined;
        if (pe) await write(`${root}/data/people/${pe[0]}`, { ex: Math.min(6, (Number(pe[1].ex) || 0) + 2) });
        await write(path, { hp: Number(s.hp) || 0 });  // nudges the sheet; the fall itself is for the table
        notes.push(`${s.name}'s Deadman's Draught ends: unconscious, and 2 levels of exhaustion.`);
      }
    }
    const foe = foeOf(it);
    if ((foe.fx || []).length) {
      const r = tickFoe(foe, tok(it).hp);
      await OBR.scene.items.updateItems([it.id], xs => { for (const x of xs) x.metadata[FOE_KEY] = r.foe; });
      if (r.ended.length) notes.push(`${tok(it).name}: ${r.ended.join(", ")} ended${r.verdict ? `, and it ${r.verdict}` : ""}.`);
    }
  }
  for (const n of notes) OBR.notification.show(n);
}

/* The fight is over: effects that only last for it end, on foes and on PC sheets. */
async function endFight(p: Combat) {
  if (!feed) return;
  const root = feed.root, items = await OBR.scene.items.getItems(Object.keys(p.ents || {}));
  for (const it of items) {
    const f = foeOf(it); if ((f.fx || []).length || f.ds) await OBR.scene.items.updateItems([it.id], xs => { for (const x of xs) x.metadata[FOE_KEY] = { ...f, fx: [], ds: undefined }; });
    const l = linkOf(it);
    if (l && l.kind === "pc") {
      const path = `${root}/data/sheets/${l.id}`, s = await read(path); if (!s) continue;
      const u: Record<string, unknown> = {};
      for (const [k, e] of Object.entries(s.effects || {})) if (e && /^\d+\s*rounds?$/i.test(String((e as any).until || ""))) u["effects/" + k] = null;
      if (Object.keys(u).length) await write(path, u);
    }
  }
  OBR.notification.show(`The fight is over after ${p.round} round${p.round === 1 ? "" : "s"}.`);
  logLine(root, `The fight is over after ${p.round} round${p.round === 1 ? "" : "s"}.`);
}
/* Only one GM window keeps the fight, so nothing is announced, counted or mirrored twice:
   the GM whose connection id sorts first (every window works out the same answer). */
async function amKeeper() {
  if ((await OBR.player.getRole()) !== "GM") return false;
  const me = { id: await OBR.player.getConnectionId(), role: "GM" };
  await startPresence();
  const others = (await OBR.party.getPlayers()).filter(p => alive(p.connectionId)).map(p => ({ id: p.connectionId, role: p.role }));
  return isWriter(me, others);
}
async function startFeed() {
  if (feed) feed.stop(); if (reqOff) { reqOff(); reqOff = null; }
  feed = new Feed(async () => { const c = await getCombat(); if (c.on && gm) mirror(c); });
  await feed.start(); ledger = feed.root; lastReq = 0;
  reqOff = watch(`${feed.root}/data/combat/req`, (v: any) => { const n = Number(v && v.next) || 0; if (gm && lastReq && n > lastReq) nextTurn(); lastReq = Math.max(lastReq, n) || Date.now(); });
}
async function elect() {
  if (!(await OBR.scene.isReady())) return;
  const now = await amKeeper();
  if (now === gm) return;
  gm = now;
  if (gm) { await startFeed(); prev = await getCombat(); await mirror(prev); }
  else { if (feed) feed.stop(); feed = null; if (reqOff) { reqOff(); reqOff = null; } }
}
async function hook() {
  if (hooked) return; hooked = true;
  OBR.party.onChange(() => { elect(); });
  onPresence(() => { elect(); });
  // foes' hit points on the Keeper's Screen follow their tokens
  let t: any = 0;
  OBR.scene.items.onChange(() => { if (!gm) return; clearTimeout(t); t = setTimeout(async () => { const c = await getCombat(); if (c.on) mirror(c); }, 400); });
  OBR.room.onMetadataChange(async m => {
    if (!gm) { prev = (m[COMBAT_KEY] as Combat) || fresh(); return; }
    // the room moved to the other ledger (the live tools or the playtest copy): follow it
    const want = m[LEDGER_KEY] === "tools-test" ? "tools-test" : "tools";
    if (want !== ledger) await startFeed();
    const c = (m[COMBAT_KEY] as Combat) || fresh();
    const p = prev; prev = c;
    if (JSON.stringify(p) === JSON.stringify(c)) return;
    if (c.on && c.round > p.round && p.on) await tickRound(c);
    if (c.on && c.phase === "s" && p.phase !== "s") OBR.broadcast.sendMessage(CH, { t: "phase", phase: "s" }, { destination: "REMOTE" });
    if (c.on && c.cur !== p.cur) await announce(c);
    if (!c.on && p.on) { OBR.broadcast.sendMessage(CH, { t: "over" }, { destination: "REMOTE" }); await endFight(p); }
    await mirror(c);
  });
}
export default async function startTracker() {
  OBR.broadcast.onMessage(CH, async ev => {
    const d = ev.data as any; if (!d || !d.t) return;
    const role = await OBR.player.getRole();
    if (role === "GM" && !gm) return;   // another GM window keeps the fight
    if (role === "GM") {
      if (d.t === "rolled") { const c = await getCombat(); if (c.ents[d.id]) { c.ents[d.id].init = Number(d.v); await setCombat(c); OBR.notification.show(`${c.ents[d.id].n} rolls ${d.v} for initiative.`); } }
      else if (d.t === "end") { const c = await getCombat(); if (c.cur === d.id) { await nextTurn(); if (feed) logLine(feed.root, `${d.by || "A player"} ended ${c.ents[d.id] ? c.ents[d.id].n + "'s" : "the"} turn.`, d.by || ""); } }
      else if (d.t === "add" && d.id) { const c = await getCombat(); const [it] = await OBR.scene.items.getItems([d.id]); if (it && !c.ents[d.id]) { c.ents[d.id] = await entFor(it, await ledgerRoot()); if (d.v != null) c.ents[d.id].init = Number(d.v); await setCombat(c); } }
      return;
    }
    if (d.t === "turn") openPrompt(`m=turn&id=${encodeURIComponent(d.id)}&n=${encodeURIComponent(d.n)}&next=${encodeURIComponent(d.next || "")}&ship=${d.ship ? 1 : ""}`, 200);
    else if (d.t === "roll") { const c = await getCombat(), n = Object.values(c.ents || {}).filter(e => e && e.pl && !e.ship).length; openPrompt("m=roll", 150 + Math.max(1, n) * 52); }
    else if (d.t === "phase") OBR.notification.show("The Ship Phase begins.");
    else if (d.t === "over") { OBR.notification.show("The fight is over."); OBR.popover.close(getPluginId("oceana-prompt")).catch(() => { }); }
  });
  const go = async () => {
    if ((await OBR.player.getRole()) === "GM") createMenus();
    await hook(); await elect();
  };
  OBR.scene.onReadyChange(r => { if (r) go(); });
  if (await OBR.scene.isReady()) go();
  OBR.player.onChange(() => { go(); });
}

const BUB = getPluginId("metadata");
/* A token with stats in the bubbles goes into the Enemy Deck as a card, and stays dealt from it. */
async function saveToDeck(items: any[]) {
  const root = await ledgerRoot(); let n = 0;
  for (const it of items) {
    const t = tok(it), id = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const card = { name: t.name || "Foe", kind: "creature", ac: t.ac || 10, hp: t.max || t.hp || 1, init: t.bon ?? 0, attacks: [], traits: [], carry: [], notes: "Saved from a token in Owlbear.", _rev: 1 };
    await putMany({ [`${root}/data/enemies/${id}`]: card });
    await OBR.scene.items.updateItems([it.id], xs => { for (const x of xs) { x.metadata["com.oceana-tools/link"] = { kind: "enemy", id, name: card.name }; x.metadata[FOE_KEY] = { card: id, carry: [], fx: [] }; const m = (x.metadata[BUB] || {}) as Record<string, unknown>; x.metadata[BUB] = { ...m, hide: true }; } });
    n++;
  }
  OBR.notification.show(`${n} saved to the Enemy Deck. Fill in their actions on the site.`);
}
function createMenus() {
  OBR.contextMenu.create({
    id: getPluginId("oceana-deck"),
    icons: [{ icon: menuIcon, label: "Save to the Enemy Deck", filter: { every: [{ key: "type", value: "IMAGE" }, { key: "layer", value: "CHARACTER", coordinator: "||" }, { key: "layer", value: "MOUNT" }], roles: ["GM"] } }],
    onClick(ctx) { saveToDeck(ctx.items); },
  });
  OBR.contextMenu.create({
    id: getPluginId("oceana-init"),
    icons: [{ icon: menuIcon, label: "Initiative: add or take out", filter: { every: [{ key: "type", value: "IMAGE" }, { key: "layer", value: "CHARACTER", coordinator: "||" }, { key: "layer", value: "MOUNT" }], roles: ["GM"] } }],
    async onClick(ctx) {
      const c = await getCombat(), root = await ledgerRoot(); let added = 0, gone = 0;
      for (const it of ctx.items) { if (c.ents[it.id]) { delete c.ents[it.id]; gone++; } else { c.ents[it.id] = await entFor(it, root); added++; } }
      await setCombat(c);
      OBR.notification.show([added ? `${added} added to initiative` : "", gone ? `${gone} taken out` : ""].filter(Boolean).join(", ") + ".");
    },
  });
}
export const initText = (r: Row) => fmtInit(r.total);
