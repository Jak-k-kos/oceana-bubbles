/* The Keeper's initiative tracker window. Everything it does is written to the room's metadata; the GM's
   background reacts (pop-ups for the players, the tools' mirror, effects counting down). */
import OBR, { Item } from "@owlbear-rodeo/sdk";
import { CH, Combat, Row, fresh, begin, advance, actNow, d20, sgn, fmtInit, phaseRows, drink, fightingOn, FOE_KEY, Foe } from "./combat";
import { Feed, getCombat, setCombat, orderNow, tok, foeOf, entFor, ledgerRoot, isToken } from "./fight";
import { read } from "./ledger";
import { PLACE_KEY } from "./weather";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
let feed: Feed;
let drawing = false, again = false;

async function draw() {
  if (drawing) { again = true; return; }
  drawing = true;
  try {
    const c = await getCombat(), { all, items } = await orderNow(c, feed);
    $("round").textContent = c.on ? `Round ${c.round}, ${c.phase === "s" ? "Ship Phase" : "Character Phase"}` : "Not fighting";
    $("bar").innerHTML = c.on
      ? `<button class="primary" id="next">Next &#9654;</button><button id="npcs">Roll for NPCs</button><button id="ask">Ask the players</button><button id="addMap">Add the map</button><button id="end">End combat</button>`
      : `<button class="primary" id="start">Start the fight</button><button id="npcs">Roll for NPCs</button><button id="ask">Ask the players</button><button id="addMap">Add the map</button><button id="clear">Clear</button>`;
    const sec = (p: "c" | "s", title: string) => { const rs = phaseRows(all, p); return `<h2>${title}</h2>${rs.map(r => rowHtml(c, r, items.get(r.key))).join("") || `<div class="empty">${p === "s" ? "No ships yet. Ships on the map join when the fight starts." : "No one yet. Right-click tokens: Initiative, or Add the map."}</div>`}`; };
    $("list").innerHTML = sec("c", "Character Phase") + sec("s", "Ship Phase");
    wire(c, all, items);
  } finally { drawing = false; if (again) { again = false; draw(); } }
}

function rowHtml(c: Combat, r: Row, it?: Item) {
  const cur = c.on && r.key === c.cur;
  if (r.kind === "wx") return `<div class="row wx${cur ? " cur" : ""}" title="${esc(r.wx?.text)}"><span>&#9729; ${r.total}</span><span class="name">${esc(r.n)}</span><span></span></div>`;
  const e = r.ent!, t = it ? tok(it) : null, foe: Foe = it ? foeOf(it) : {};
  const chips: string[] = [];
  if (e.held) chips.push(`<span class="chip">holding</span>`);
  if (e.sur && c.round <= 1) chips.push(`<span class="chip">surprised</span>`);
  if (t && t.max > 0 && t.hp <= 0) chips.push(`<span class="chip bad">${fightingOn(foe) ? `fighting on, ${foe.ds?.f || 0} failed` : "down"}</span>`);
  if (foe.state === "dead") chips.push(`<span class="chip bad">dead</span>`); else if (foe.state === "out") chips.push(`<span class="chip bad">out</span>`);
  for (const x of foe.fx || []) chips.push(`<span class="chip" title="${esc(x.text)}">${esc(x.n)}: ${x.left} rd</span>`);
  if (!e.pl) chips.push(`<span class="chip">GM only</span>`);
  if (t && it && it.visible === false) chips.push(`<span class="chip">hidden</span>`);
  if (e.ship) { const add = (r.total ?? 0) - (e.init ?? 0); chips.push(`<span class="chip">init ${sgn(e.bon)}${add ? `, Command ${sgn(Math.round(add))}: acts on ${fmtInit(r.total)}` : ""}</span>`); }
  const carry = (foe.carry || []).filter(x => x.n > 0).map(x => `<button class="tiny" data-drink="${esc(x.name)}" title="${esc(x.text)}">Drink ${esc(x.name)} (${x.n})</button>`).join("");
  const ds = fightingOn(foe) && t && t.hp <= 0 ? `<button class="tiny" data-ds="f">+fail</button><button class="tiny" data-ds="s">+pass</button>` : "";
  return `<div class="row${cur ? " cur" : ""}${r.skip ? " skip" : ""}" data-id="${esc(e.id)}">
    <input class="init" data-init value="${e.init == null ? "" : fmtInit(e.init)}" placeholder="?" title="Initiative (bonus ${sgn(e.bon)})">
    <span class="name" data-sel><b>${esc(e.n)}</b>${t ? ` <span class="note">${t.hp}/${t.max} AC ${t.ac}</span>` : ""}<div class="chips">${chips.join("")}</div></span>
    <span class="acts"><button class="tiny" data-roll title="d20 ${sgn(e.bon)}">d20</button>${e.ship ? `<button class="tiny" data-cmd="-1">Cmd -</button><button class="tiny" data-cmd="1">Cmd +</button>` : ""}${e.held ? `<button class="tiny" data-act>Act now</button>` : `<button class="tiny" data-hold>Hold</button>`}<button class="tiny" data-sur>${e.sur ? "Not surprised" : "Surprised"}</button><button class="tiny" data-out title="Take out of the fight">x</button>${carry}${ds}</span></div>`;
}

async function change(f: (c: Combat) => Combat | void | Promise<Combat | void>) { const c = await getCombat(); const r = await f(c); await setCombat(r || c); }

function wire(_c: Combat, _all: Row[], items: Map<string, Item>) {
  const on = (id: string, f: () => void) => { const b = document.getElementById(id); if (b) b.onclick = f; };
  on("start", async () => { await addShips(); const c2 = await getCombat(); const o = await orderNow(c2, feed); if (o.all.some(r => r.kind === "ent" && r.total == null && !r.pl)) await rollNpcs(); const c3 = await getCombat(); await setCombat(begin(c3, (await orderNow(c3, feed)).all).c); });
  on("next", async () => { const c2 = await getCombat(); await setCombat(advance(c2, (await orderNow(c2, feed)).all).c); });
  on("npcs", rollNpcs);
  on("ask", () => OBR.broadcast.sendMessage(CH, { t: "roll" }, { destination: "REMOTE" }).then(() => OBR.notification.show("The players are asked to roll.")));
  on("addMap", addMap);
  on("end", async () => { const b = $("end"); if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Sure? Click again"; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ""; b.textContent = "End combat"; } }, 3000); return; } await setCombat(fresh()); });
  on("clear", async () => setCombat(fresh()));
  document.querySelectorAll<HTMLElement>(".row[data-id]").forEach(row => {
    const id = row.dataset.id as string, q = (s: string) => row.querySelector(s) as HTMLElement | null;
    const inp = q("[data-init]") as HTMLInputElement;
    inp.onchange = () => change(c => { const v = inp.value.trim(); c.ents[id].init = v === "" ? null : Number(v); });
    q("[data-roll]")!.onclick = () => change(c => { c.ents[id].init = d20() + (c.ents[id].bon || 0); });
    q("[data-sel]")!.onclick = () => OBR.player.select([id]);
    const hold = q("[data-hold]"); if (hold) hold.onclick = () => change(async c => { c.ents[id].held = true; if (c.cur === id) return advance(c, (await orderNow(c, feed)).all).c; });
    const act = q("[data-act]"); if (act) act.onclick = () => change(async c => actNow(c, (await orderNow(c, feed)).all, id));
    q("[data-sur]")!.onclick = () => change(c => { c.ents[id].sur = !c.ents[id].sur; });
    q("[data-out]")!.onclick = () => change(async c => { const nx = c.cur === id ? advance(c, (await orderNow(c, feed)).all).c : c; delete nx.ents[id]; return nx; });
    row.querySelectorAll<HTMLElement>("[data-cmd]").forEach(b => b.onclick = () => change(c => { c.ents[id].cmd = (c.ents[id].cmd || 0) + Number(b.dataset.cmd); }));
    row.querySelectorAll<HTMLElement>("[data-drink]").forEach(b => b.onclick = async () => {
      const it = items.get(id); if (!it) return;
      const r = drink(foeOf(it), b.dataset.drink as string);
      if (!r.ok) { OBR.notification.show(`It can't: ${r.why}.`); return; }
      await OBR.scene.items.updateItems([id], xs => { for (const x of xs) x.metadata[FOE_KEY] = r.foe; });
      OBR.notification.show(`${tok(it).name} drinks ${b.dataset.drink}.`);
    });
    row.querySelectorAll<HTMLElement>("[data-ds]").forEach(b => b.onclick = async () => {
      const it = items.get(id); if (!it) return; const f = foeOf(it), ds = { s: f.ds?.s || 0, f: f.ds?.f || 0 };
      if (b.dataset.ds === "f") ds.f = Math.min(3, ds.f + 1); else ds.s = Math.min(3, ds.s + 1);
      await OBR.scene.items.updateItems([id], xs => { for (const x of xs) x.metadata[FOE_KEY] = { ...f, ds }; });
    });
  });
}

async function rollNpcs() {
  await change(c => { for (const e of Object.values(c.ents)) if (e && !e.pl && e.init == null) e.init = d20() + (e.bon || 0); });
}
/* Everything on the map: visible tokens on the character and mount layers, ships included. */
async function addMap() {
  const root = await ledgerRoot(), its = (await OBR.scene.items.getItems(isToken)).filter(i => i.visible !== false);
  const c = await getCombat(); let n = 0;
  for (const it of its) if (!c.ents[it.id]) { c.ents[it.id] = await entFor(it, root); n++; }
  await setCombat(c); OBR.notification.show(`${n} added.`);
}
/* Every ship on the map goes into the Ship Phase when the fight starts: the party's and enemy ships. */
async function addShips() {
  const root = await ledgerRoot(), its = await OBR.scene.items.getItems(isToken), c = await getCombat();
  for (const it of its) { const l = tok(it).link; if (!l || c.ents[it.id]) continue; if (l.kind === "ship" || (l.kind as string) === "enemy") { const e = await entFor(it, root); if (e.ship) { e.init = d20() + e.bon; c.ents[it.id] = e; } } }
  await setCombat(c);
}

OBR.onReady(async () => {
  if ((await OBR.player.getRole()) !== "GM") { $("list").innerHTML = `<p class="note">The tracker is the GM's.</p>`; return; }
  feed = new Feed(draw); await feed.start();
  OBR.room.onMetadataChange(async m => { const want = m["com.oceana-tools/ledger"] === "tools-test" ? "tools-test" : "tools"; if (want !== feed.root) await feed.start(); draw(); });
  OBR.scene.items.onChange(() => draw());
  draw(); drawWx();
  OBR.scene.onMetadataChange(() => drawWx());
});
/* Which ship or port this map shows, for the weather (the tools' Weather and Water card). */
async function drawWx() {
  const root = await ledgerRoot(), pl = (await read(root + "/data/places")) || {}, cur = ((await OBR.scene.getMetadata())[PLACE_KEY] as string) || "";
  $("wxpick").innerHTML = `Every ship on this map shares its weather. Also share it with <select id="wxp"><option value="">nowhere else (the party's place if no ship is here)</option>${Object.entries(pl).sort((a: any, b: any) => (a[1].order || 0) - (b[1].order || 0)).map(([k, v]: any) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(v.name || k)}</option>`).join("")}</select>`;
  ($("wxp") as HTMLSelectElement).onchange = async e => { const v = (e.target as HTMLSelectElement).value; await OBR.scene.setMetadata({ [PLACE_KEY]: v || null }); };
}
