/* The Ship's Tools sync: the plain logic, kept apart from Owlbear and Firebase so it can be tested.
   A token is linked to one record in the tools:
     pc    -> <root>/data/sheets/<id>     { hp, hpMax, temp, ac }
     card  -> <root>/data/cards/<id>      { hp, hpMax, temp, ac }       crew and companion cards
     ship  -> <root>/data/places/<id>     { hull, stats: { hullMax, ac } }   Hull Points for ships
   Hit points, temporary hit points and Armor Class go both ways. The maximum comes from the tools. */

export type LinkKind = "pc" | "card" | "ship" | "enemy";
export interface Link { kind: LinkKind; id: string; name?: string }
export interface Stats { hp: number; max: number; temp: number; ac: number }

export const LINK_KEY = "com.oceana-tools/link";
export const LEDGER_KEY = "com.oceana-tools/ledger";   // room metadata: "tools" or "tools-test"

export const recordPath = (root: string, l: Link) =>
  `${root}/data/${l.kind === "pc" ? "sheets" : l.kind === "card" ? "cards" : "places"}/${l.id}`;

const n = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : d);

export function statsFromRecord(kind: LinkKind, rec: any): Stats | null {
  if (!rec || typeof rec !== "object") return null;
  if (kind === "ship") {
    const st = rec.stats || {};
    const max = n(st.hullMax);
    return { hp: rec.hull != null ? n(rec.hull) : max, max, temp: 0, ac: n(st.ac) };
  }
  return { hp: n(rec.hp), max: n(rec.hpMax), temp: n(rec.temp), ac: n(rec.ac) };
}

// The writes (relative to the record) that bring the tools in line with the token.
export function updatesFromStats(kind: LinkKind, before: Stats, after: Stats): Record<string, number> {
  const u: Record<string, number> = {};
  if (kind === "ship") {
    if (after.hp !== before.hp) u["hull"] = after.hp;
    if (after.ac !== before.ac) u["stats/ac"] = after.ac;
    return u;
  }
  if (after.hp !== before.hp) u["hp"] = after.hp;
  if (after.temp !== before.temp) u["temp"] = Math.max(0, after.temp);
  if (after.ac !== before.ac) u["ac"] = after.ac;
  return u;
}

export const sameStats = (a: Stats | null | undefined, b: Stats | null | undefined) =>
  !!a && !!b && a.hp === b.hp && a.max === b.max && a.temp === b.temp && a.ac === b.ac;

/* What to do when one side moves.
   last = what both sides agreed on at the last sync. */
export interface Decision { toToken?: Stats; toTools?: boolean; agreed: Stats }
export function decide(last: Stats | null, token: Stats, tools: Stats | null): Decision {
  if (!tools) return { agreed: token };
  // first meeting, or the tools changed (if both changed at once the ledger wins: the sheet is what counts)
  if (!last || !sameStats(tools, last)) return sameStats(token, tools) ? { agreed: tools } : { toToken: tools, agreed: tools };
  if (sameStats(token, last)) return { agreed: last };
  // the token moved: hit points, temporary hit points and AC go to the tools; the maximum stays theirs
  const want: Stats = { hp: token.hp, temp: token.temp, ac: token.ac, max: tools.max };
  return { agreed: want, toTools: true, toToken: token.max !== tools.max ? want : undefined };
}

export function linkLabel(l: Link) {
  return `${l.kind === "pc" ? "Character" : l.kind === "card" ? "Crew card" : l.kind === "enemy" ? "The Enemy Deck" : "Ship"}: ${l.name || l.id}`;
}

/* One window in the room keeps the sync, so changes are written once.
   The GM's window if the GM is there; otherwise the player whose connection id sorts first
   (every window works out the same answer), so the bubbles keep moving when the GM is away. */
export interface Seat { id: string; role: string }
export function isWriter(me: Seat, others: Seat[]): boolean {
  const all = [me, ...others];
  const gms = all.filter(p => p.role === "GM");
  const pool = gms.length ? gms : all;
  const first = pool.map(p => p.id).sort()[0];
  return first === me.id;
}
