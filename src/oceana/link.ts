import OBR from "@owlbear-rodeo/sdk";
import { LINK_KEY, LEDGER_KEY, Link, linkLabel } from "./core";
import { read } from "./ledger";

const $ = (id: string) => document.getElementById(id) as HTMLElement;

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
    const [sheets, cards, places] = await Promise.all([read(root + "/data/sheets"), read(root + "/data/cards"), read(root + "/data/places")]);
    const opt = (kind: string, k: string, name: string) => `<option value="${kind}|${k}" ${cur && cur.kind === kind && cur.id === k ? "selected" : ""}>${name.replace(/</g, "&lt;")}</option>`;
    const sort = (o: any) => Object.entries(o || {}).filter(([, v]: any) => v && !v.archived && !v.retired).sort((a: any, b: any) => String(a[1].name).localeCompare(String(b[1].name)));
    pick.innerHTML = `<option value="">Choose...</option>
      <optgroup label="Characters">${sort(sheets).map(([k, v]: any) => opt("pc", k, v.name || k)).join("")}</optgroup>
      <optgroup label="Crew and companion cards">${sort(cards).map(([k, v]: any) => opt("card", k, v.name || k)).join("")}</optgroup>
      <optgroup label="Ships (Hull Points)">${sort(places).filter(([, v]: any) => v.kind === "ship").map(([k, v]: any) => opt("ship", k, v.name || k)).join("")}</optgroup>`;
  } catch (e) {
    pick.innerHTML = `<option value="">The ledger couldn't be read</option>`;
    console.error(e);
  }
  $("link").onclick = async () => {
    if (!pick.value) return;
    const [kind, key] = pick.value.split("|");
    const name = pick.options[pick.selectedIndex].textContent || key;
    await OBR.scene.items.updateItems([id], items => { for (const it of items) it.metadata[LINK_KEY] = { kind, id: key, name }; });
    OBR.notification.show("Linked to " + name + ".");
    OBR.contextMenu.close?.();
  };
  $("unlink").onclick = async () => {
    await OBR.scene.items.updateItems([id], items => { for (const it of items) delete it.metadata[LINK_KEY]; });
    OBR.notification.show("Unlinked.");
  };
});
