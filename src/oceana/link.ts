import OBR from "@owlbear-rodeo/sdk";
import { LINK_KEY, LEDGER_KEY, Link, linkLabel } from "./core";
import { read } from "./ledger";
import { getPluginId } from "../getPluginId";
import { FOE_KEY } from "./combat";
import { HEALTH_METADATA_ID, MAX_HEALTH_METADATA_ID, TEMP_HEALTH_METADATA_ID, ARMOR_CLASS_METADATA_ID, HIDE_METADATA_ID } from "../metadataHelpers/itemMetadataIds";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
let ENEMIES: Record<string, any> = {};
const BUBBLES = getPluginId("metadata"), NAME = getPluginId("name");
/* A token dealt from the Enemy Deck: the card's HP, AC and initiative bonus, hidden from the players,
   numbered if more than one shares the card, carrying the card's draughts. */
async function linkFoe(id: string, key: string, card: any) {
  const others = await OBR.scene.items.getItems(it => { const l = it.metadata[LINK_KEY] as any; return !!l && l.kind === "enemy" && l.id === key && it.id !== id; });
  const ship = card.kind === "ship", max = Number(ship ? (card.ship || {}).hullMax ?? card.hp : card.hp) || 1;
  const nm = others.length ? `${card.name} ${others.length + 1}` : card.name;
  const carry = (card.carry || []).map((c: any) => ({ name: c.name, n: Number(c.n) || 1, until: c.until || "", text: c.text || "" }));
  await OBR.scene.items.updateItems([id], items => { for (const it of items) {
    const m = (it.metadata[BUBBLES] || {}) as Record<string, unknown>;
    it.metadata[BUBBLES] = { ...m, [HEALTH_METADATA_ID]: max, [MAX_HEALTH_METADATA_ID]: max, [TEMP_HEALTH_METADATA_ID]: 0, [ARMOR_CLASS_METADATA_ID]: Number(card.ac) || 10, [HIDE_METADATA_ID]: true };
    it.metadata[LINK_KEY] = { kind: "enemy", id: key, name: card.name };
    it.metadata[FOE_KEY] = { card: key, carry, fx: [] };
    it.metadata[NAME] = nm; it.name = nm;
  } });
}

OBR.onReady(async () => {
  const sel = await OBR.player.getSelection();
  const id = sel && sel[0];
  if (!id) { $("now").textContent = "Select one token first."; return; }
  const [item] = await OBR.scene.items.getItems([id]);
  const cur = item && (item.metadata[LINK_KEY] as Link | undefined);
  $("now").textContent = cur ? "Linked to " + linkLabel(cur) + "." : "Not linked yet.";
  const meta = await OBR.room.getMetadata();
  const root = meta[LEDGER_KEY] === "tools-test" ? "tools-test" : "tools";
  const ledger = $("ledger") as HTMLSelectElement;
  ledger.value = root;
  ledger.onchange = () => OBR.room.setMetadata({ [LEDGER_KEY]: ledger.value }).then(() => location.reload());
  const pick = $("pick") as HTMLSelectElement;
  try {
    const [sheets, cards, places, foes] = await Promise.all([read(root + "/data/sheets"), read(root + "/data/cards"), read(root + "/data/places"), read(root + "/data/enemies")]);
    ENEMIES = foes || {};
    const opt = (kind: string, k: string, name: string) => `<option value="${kind}|${k}" ${cur && cur.kind === kind && cur.id === k ? "selected" : ""}>${name.replace(/</g, "&lt;")}</option>`;
    const sort = (o: any) => Object.entries(o || {}).filter(([, v]: any) => v && !v.archived && !v.retired).sort((a: any, b: any) => String(a[1].name).localeCompare(String(b[1].name)));
    pick.innerHTML = `<option value="">Choose...</option>
      <optgroup label="Characters">${sort(sheets).map(([k, v]: any) => opt("pc", k, v.name || k)).join("")}</optgroup>
      <optgroup label="Crew and companion cards">${sort(cards).map(([k, v]: any) => opt("card", k, v.name || k)).join("")}</optgroup>
      <optgroup label="Ships (Hull Points)">${sort(places).filter(([, v]: any) => v.kind === "ship").map(([k, v]: any) => opt("ship", k, v.name || k)).join("")}</optgroup>
      <optgroup label="The Enemy Deck (each token keeps its own HP)">${sort(foes).filter(([k]: any) => k[0] !== "_").map(([k, v]: any) => opt("enemy", k, v.name || k)).join("")}</optgroup>`;
  } catch (e) {
    pick.innerHTML = `<option value="">The ledger couldn't be read</option>`;
    console.error(e);
  }
  $("link").onclick = async () => {
    if (!pick.value) return;
    const [kind, key] = pick.value.split("|");
    const name = pick.options[pick.selectedIndex].textContent || key;
    if (kind === "enemy") { await linkFoe(id, key, ENEMIES[key] || {}); OBR.notification.show("Dealt from the deck: " + name + "."); return; }
    await OBR.scene.items.updateItems([id], items => { for (const it of items) it.metadata[LINK_KEY] = { kind, id: key, name }; });
    OBR.notification.show("Linked to " + name + ".");
    (OBR.contextMenu as any).close?.();
  };
  $("unlink").onclick = async () => {
    await OBR.scene.items.updateItems([id], items => { for (const it of items) { delete it.metadata[LINK_KEY]; delete it.metadata[FOE_KEY]; } });
    OBR.notification.show("Unlinked.");
  };
});
