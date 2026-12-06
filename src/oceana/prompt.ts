/* The players' pop-ups: whose turn it is (with End my turn), and the roll for initiative when a fight starts. */
import OBR from "@owlbear-rodeo/sdk";
import { CH, d20, sgn } from "./combat";
import { getCombat, setCombat, PROMPT_ID } from "./fight";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const q = new URLSearchParams(location.search);
const close = () => OBR.popover.close(PROMPT_ID);

OBR.onReady(async () => {
  if (q.get("m") === "loot") {
    const ns: string[] = JSON.parse(q.get("n") || "[]"), us: string[] = JSON.parse(q.get("u") || "[]");
    $("body").innerHTML = `<h1>Loot!</h1>${ns.map((n, i) => `<p><a href="${esc(us[i])}" target="_blank" rel="noopener">${esc(n)}</a></p>`).join("")}<p class="small">There for the taking, in the Ship's Tools.</p><div class="bar"><button id="ok">Close</button></div>`;
    $("ok").onclick = close;
    return;
  }
  if (q.get("m") === "turn") {
    const n = q.get("n") || "Someone", nx = q.get("next") || "";
    $("body").innerHTML = `<h1>${q.get("ship") ? "&#9875; " : ""}${esc(n)}'s turn</h1>${nx ? `<p>${esc(nx)} is up next.</p>` : ""}<div class="bar"><button class="primary" id="end">End my turn</button><button id="ok">Close</button></div><p class="small">Anyone can end the turn here; it shows in the log.</p>`;
    $("end").onclick = async () => { await OBR.broadcast.sendMessage(CH, { t: "end", id: q.get("id"), by: await OBR.player.getName() }, { destination: "REMOTE" }); close(); };
    $("ok").onclick = close;
    return;
  }
  // Rolling for initiative: every token the players may edit that hasn't a number yet.
  // The number goes straight into the fight (any window may write it), and the GM's window
  // is told as well so it shows the roll; either one alone is enough.
  const put = async (id: string, v: number) => {
    if (!id || !isFinite(v)) return;
    const c = await getCombat();
    if (c.ents[id]) { c.ents[id].init = v; await setCombat(c); }
    await OBR.broadcast.sendMessage(CH, { t: "rolled", id, v }, { destination: "REMOTE" });
    draw();
  };
  const draw = async () => {
    const c = await getCombat(), ents = Object.values(c.ents || {}).filter(e => e && e.pl && !e.ship);
    $("body").innerHTML = `<h1>Roll for initiative!</h1>${ents.map(e => `<div class="who ${e.init != null ? "done" : ""}"><span><b>${esc(e.n)}</b> <span class="small">${sgn(e.bon)}</span></span>${e.init != null ? `<span>${Math.round(e.init)}</span><span></span><span></span>` : `<button class="primary" data-roll="${esc(e.id)}" data-b="${e.bon}">Roll</button><input type="number" data-in="${esc(e.id)}" placeholder="rolled"><button data-put="${esc(e.id)}">Use</button>`}</div>`).join("") || "<p>No one to roll for.</p>"}
      <p class="small">Roll uses the character's bonus; or type what you rolled at the table (bonus included) and press Use.</p><div class="bar"><button id="ok">Close</button></div>`;
    document.querySelectorAll<HTMLElement>("[data-roll]").forEach(b => b.onclick = () => put(b.dataset.roll || "", d20() + Number(b.dataset.b || 0)));
    document.querySelectorAll<HTMLElement>("[data-put]").forEach(b => b.onclick = () => { const i = document.querySelector<HTMLInputElement>(`[data-in="${b.dataset.put}"]`); if (i && i.value !== "") put(b.dataset.put || "", Number(i.value)); else if (i) i.focus(); });
    document.querySelectorAll<HTMLInputElement>("[data-in]").forEach(i => i.onkeydown = ev => { if (ev.key === "Enter" && i.value !== "") put(i.dataset.in || "", Number(i.value)); });
    $("ok").onclick = close;
  };
  OBR.room.onMetadataChange(draw);
  draw();
});
