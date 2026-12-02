/* The Oceana initiative tracker: the plain rules, kept apart from Owlbear and Firebase so they can be tested.
   The fight lives in the room's metadata (COMBAT_KEY), kept small. Two phases each round, as in Sails and Seas:
   the Character Phase (characters, crew and foes), then the Ship Phase (ships, by initiative plus Command).
   Weather rows come from the Keeper's environment notes in the tools and are never stored here. */

export const COMBAT_KEY = "com.oceana-tools/combat";
export const FOE_KEY = "com.oceana-tools/foe";    // on a token linked to the enemy deck: draughts, effects, death saves
export const INIT_KEY = "com.oceana-tools/init";  // on any token: its initiative bonus
export const CH = "com.oceana-tools/tracker";     // broadcast channel

export type Phase = "c" | "s";
export interface Ent {
  id: string;            // the token's id (an entry is always a token)
  n: string;             // its name as shown
  ship?: boolean;        // goes in the Ship Phase
  init: number | null;   // the roll, bonus included
  bon: number;           // initiative bonus
  dex: number;           // for ties
  pl?: boolean;          // players may roll and edit it (not GM-only in the bubbles)
  fr?: boolean;          // friendly: its turn is announced to the players
  sur?: boolean;         // surprised: skipped in round 1
  held?: boolean;        // holding its turn
  cmd?: number;          // ships: Command bonus added by hand this round
  gone?: boolean;        // left the map
}
export interface Combat { on: boolean; round: number; phase: Phase; cur: string | null; ents: Record<string, Ent> }
export interface Wx { id: string; n: string; count: number; phase: Phase; text?: string }
export interface Row { key: string; kind: "ent" | "wx"; phase: Phase; n: string; total: number | null; dex: number; pl: boolean; fr: boolean; skip: boolean; ent?: Ent; wx?: Wx }

export const fresh = (): Combat => ({ on: false, round: 0, phase: "c", cur: null, ents: {} });

/* Everyone in order. extra.cmd: Command bonus from the tools per ship token; extra.down: token ids out of the fight. */
export function rows(c: Combat, wx: Wx[], extra: { cmd?: Record<string, number>; down?: Set<string> } = {}): Row[] {
  const out: Row[] = [];
  for (const e of Object.values(c.ents || {})) {
    if (!e || e.gone) continue;
    const ph: Phase = e.ship ? "s" : "c";
    const tot = e.init == null ? null : e.init + (e.ship ? (extra.cmd?.[e.id] || 0) + (e.cmd || 0) : 0);
    const skip = !!e.held || (!!e.sur && c.round <= 1) || !!extra.down?.has(e.id);
    out.push({ key: e.id, kind: "ent", phase: ph, n: e.n, total: tot, dex: e.dex || 0, pl: !!e.pl, fr: !!e.fr, skip, ent: e });
  }
  for (const w of wx) out.push({ key: "wx:" + w.id, kind: "wx", phase: w.phase, n: w.n, total: w.count, dex: -99, pl: false, fr: false, skip: false, wx: w });
  return out.sort(byOrder);
}
/* Higher first; a tie goes to higher Dex, then players before NPCs, then the weather last, then by name. */
export function byOrder(a: Row, b: Row) {
  const at = a.total ?? -999, bt = b.total ?? -999;
  if (bt !== at) return bt - at;
  if (a.kind !== b.kind) return a.kind === "wx" ? 1 : -1;
  if (b.dex !== a.dex) return b.dex - a.dex;
  if (a.pl !== b.pl) return a.pl ? -1 : 1;
  return a.n.localeCompare(b.n);
}
export const phaseRows = (all: Row[], p: Phase) => all.filter(r => r.phase === p);

export interface Step { c: Combat; newRound: boolean; newPhase: boolean; row: Row | null }
/* Next: the next one in this phase who isn't skipped; past the end of the Character Phase comes the
   Ship Phase, and past the end of that a new round. Holding, surprised (round 1) and downed foes are passed over. */
export function advance(c0: Combat, all: Row[]): Step {
  const c: Combat = JSON.parse(JSON.stringify(c0));
  let newRound = false, newPhase = false;
  const take = (p: Phase, from: number) => phaseRows(all, p).slice(from).find(r => !r.skip && r.total != null) || null;
  if (!c.on) return { c, newRound, newPhase, row: null };
  const list = phaseRows(all, c.phase), i = list.findIndex(r => r.key === c.cur);
  let row = take(c.phase, i + 1);
  for (let guard = 0; !row && guard < 4; guard++) {
    if (c.phase === "c") { c.phase = "s"; newPhase = true; }
    else { c.phase = "c"; c.round += 1; newRound = true; newPhase = true; for (const e of Object.values(c.ents)) if (e) e.cmd = 0; }
    row = take(c.phase, 0);
  }
  c.cur = row ? row.key : null;
  return { c, newRound, newPhase, row };
}
/* Start: round 1, the first in the Character Phase (or the Ship Phase if no characters). */
export function begin(c0: Combat, all: Row[]): Step {
  const c: Combat = JSON.parse(JSON.stringify(c0));
  c.on = true; c.round = 1; c.phase = "c"; c.cur = null;
  const pre: Combat = { ...c, cur: "__start__" };
  const st = advance(pre, all.map(r => r));
  st.c.round = 1; st.newRound = false;
  return st;
}
/* Who's up next after a row, for the "X is up next" line. */
export function upNext(c: Combat, all: Row[]): Row | null { const s = advance(c, all); return s.row; }
/* Hold and act now: a held creature leaves the order and comes back in just after whoever is acting now. */
export function actNow(c0: Combat, all: Row[], id: string): Combat {
  const c: Combat = JSON.parse(JSON.stringify(c0)), e = c.ents[id]; if (!e) return c;
  e.held = false;
  const cur = all.find(r => r.key === c.cur);
  if (cur && cur.total != null) e.init = cur.total - 0.01;
  c.cur = id;
  return c;
}
export const d20 = () => 1 + Math.floor(Math.random() * 20);
export const sgn = (n: number) => (n >= 0 ? "+" : "") + n;
export const fmtInit = (n: number | null) => n == null ? "-" : String(Math.round(n));

/* Draughts and effects on a foe token. left = rounds left. */
export interface FoeFx { n: string; left: number; text?: string; dm?: boolean }
export interface Carry { name: string; n: number; until?: string; text?: string }
export interface Foe { card?: string; carry?: Carry[]; fx?: FoeFx[]; ds?: { s: number; f: number }; state?: "dead" | "out" | null }
export const roundsOf = (until: string | undefined) => {
  const m = String(until || "").match(/(\d+)\s*(round|minute|hour)/i); if (!m) return 10;
  return /round/i.test(m[2]) ? +m[1] : /minute/i.test(m[2]) ? +m[1] * 10 : +m[1] * 600;
};
export const isDeadman = (n: string) => /dead\s*man'?s draught/i.test(n || "");
/* A new round: every effect counts down. The Deadman's Draught ending settles the foe. */
export function tickFoe(f: Foe, hp: number): { foe: Foe; ended: string[]; verdict: string | null } {
  const foe: Foe = JSON.parse(JSON.stringify(f || {})), ended: string[] = []; let verdict: string | null = null;
  foe.fx = (foe.fx || []).map(x => ({ ...x, left: x.left - 1 })).filter(x => {
    if (x.left > 0) return true;
    ended.push(x.n);
    if (x.dm) { const fails = foe.ds?.f || 0; if (fails >= 3) { foe.state = "dead"; verdict = "dies"; } else if (hp <= 0) { foe.state = "out"; verdict = "falls, dying"; } else { foe.state = "out"; verdict = "drops unconscious"; } }
    return false;
  });
  return { foe, ended, verdict };
}
export const fightingOn = (f: Foe | undefined) => !!(f && (f.fx || []).some(x => x.dm));

/* Round-counted effects on a PC sheet in the tools: "3 rounds" and "1 minute" count down with the fight. */
export function tickSheetFx(effects: Record<string, any>): { set: Record<string, unknown>; ended: string[]; deadman: boolean } {
  const set: Record<string, unknown> = {}, ended: string[] = []; let deadman = false;
  for (const [k, e] of Object.entries(effects || {})) {
    if (!e || typeof e !== "object") continue;
    const m = String(e.until || "").match(/^(\d+)\s*(rounds?|minutes?)$/i); if (!m) continue;
    const left = (/minute/i.test(m[2]) ? +m[1] * 10 : +m[1]) - 1;
    if (left > 0) set["effects/" + k + "/until"] = left + " round" + (left === 1 ? "" : "s");
    else { set["effects/" + k] = null; ended.push(e.name); if (isDeadman(e.name)) deadman = true; }
  }
  return { set, ended, deadman };
}

/* A foe drinks one of what it carries. Two draughts at a time, as for anyone. */
export function drink(f: Foe, name: string): { foe: Foe; ok: boolean; why?: string } {
  const foe: Foe = JSON.parse(JSON.stringify(f || {}));
  const c = (foe.carry || []).find(x => x.name === name);
  if (!c || c.n <= 0) return { foe, ok: false, why: "none left" };
  if ((foe.fx || []).length >= 2) return { foe, ok: false, why: "two draughts already working" };
  c.n -= 1;
  foe.fx = (foe.fx || []).concat([{ n: name, left: roundsOf(c.until), text: c.text, dm: isDeadman(name) }]);
  if (isDeadman(name)) foe.ds = { s: 0, f: 0 };
  return { foe, ok: true };
}
