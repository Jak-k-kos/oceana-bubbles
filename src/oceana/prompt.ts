/* The players' pop-ups: whose turn it is (with End my turn), and the roll for initiative when a fight starts. */
import OBR from "@owlbear-rodeo/sdk";
import { CH, d20, sgn } from "./combat";
import { getCombat, PROMPT_ID } from "./fight";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const q = new URLSearchParams(location.search);
const close = () => OBR.popover.close(PROMPT_ID);

OBR.onReady(async () => {
  if (q.get("m") === "turn") {
    const n = q.get("n") || "Someone", nx = q.get("next") || "";
    $("body").innerHTML = `<h1>${q.get("ship") ? "&#9875; " : ""}${esc(n)}'s turn</h1>${nx ? `<p>${esc(nx)} is up next.</p>` : ""}<div class="bar"><button class="primary" id="end">End my turn</button><button id="ok">Close</button></div><p class="small">Anyone can end the turn here; it shows in the log.</p>`;
    $("end").onclick = async () => { await OBR.broadcast.sendMessage(CH, { t: "end", id: q.get("id"), by: await OBR.player.getName() }, { destination: "REMOTE" }); close(); };
    $("ok").onclick = close;
    return;
  }
  // Rolling for initiative: every token the players may edit that hasn't a number yet
  const draw = async () => {
    const c = await getCombat(), ents = Object.values(c.ents || {}).filter(e => e && e.pl && !e.ship);
    $("body").innerHTML = `<h1>Roll for initiative!</h1>${ents.map(e => `<div class="who ${e.init != null ? "done" : ""}"><span><b>${esc(e.n)}</b> <span class="small">${sgn(e.bon)}</span></span>${e.init != null ? `<span>${Math.round(e.init)}</span><span></span><span></span>` : `<button class="primary" data-roll="${esc(e.id)}" data-b="${e.bon}">Roll</button><input type="number" data-in="${esc(e.id)}" placeholder="rolled"><button data-put="${esc(e.id)}">Use</button>`}</div>`).join("") || "<p>No one to roll for.</p>"}
      <p class="small">Roll uses the character's bonus; or type what you rolled at the table (bonus included) and press Use.</p><div class="bar"><button id="ok">Close</button></div>`;
    document.querySelectorAll<HTMLElement>("[data-roll]").forEach(b => b.onclick = () => OBR.broadcast.sendMessage(CH, { t: "rolled", id: b.dataset.roll, v: d20() + Number(b.dataset.b || 0) }, { destination: "REMOTE" }));
    document.querySelectorAll<HTMLElement>("[data-put]").forEach(b => b.onclick = () => { const i = document.querySelector<HTMLInputElement>(`[data-in="${b.dataset.put}"]`); if (i && i.value !== "") OBR.broadcast.sendMessage(CH, { t: "rolled", id: b.dataset.put, v: Number(i.value) }, { destination: "REMOTE" }); });
    $("ok").onclick = close;
  };
  OBR.room.onMetadataChange(draw);
  draw();
});
