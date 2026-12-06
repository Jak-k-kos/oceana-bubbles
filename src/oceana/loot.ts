/* Loot! When the Keeper reveals a loot pile in the tools (Search the bodies, or ticking a pile shown),
   every player's window opens a pop-up with the way to it on the site. The Keeper's window doesn't. */
import OBR from "@owlbear-rodeo/sdk";
import { watch } from "./ledger";
import { ledgerRoot, openPrompt } from "./fight";

const SITE = "https://jak-k-kos.github.io/Oceana/static/";
let seen: Set<string> | null = null, off: (() => void) | null = null, root = "";

async function follow() {
  const r = await ledgerRoot(); if (r === root && off) return;
  root = r; if (off) off(); seen = null;
  off = watch(`${root}/data/piles`, async (v: any) => {
    const open = Object.entries(v || {}).filter(([, p]: any) => p && p.revealed).map(([k]) => k);
    if (seen === null) { seen = new Set(open); return; }
    const fresh = open.filter(k => !seen!.has(k)); fresh.forEach(k => seen!.add(k));
    if (!fresh.length || (await OBR.player.getRole()) === "GM") return;
    const q = new URLSearchParams({ m: "loot", n: JSON.stringify(fresh.map(k => (v[k] && v[k].name) || "Loot")), u: JSON.stringify(fresh.map(k => `${SITE}${root}/index.html#/inv/pile:${k}`)) });
    await openPrompt(q.toString(), 150 + fresh.length * 40);
  });
}
export default async function startLoot() {
  OBR.room.onMetadataChange(() => { follow(); });
  await follow();
}
