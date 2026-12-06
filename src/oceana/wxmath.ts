/* The weather's numbers, both ways: the tools' words and the Owlbear Weather extension's values. */
export type Wx = { temp?: string; sky?: string; lvl?: string; wind?: string; dir?: string };
export type Owl = { type: string; density?: number; speed?: number; direction?: { x: number; y: number } };

export const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const VEC: Record<string, { x: number; y: number }> = { N: { x: 0, y: 1 }, NE: { x: 1, y: 1 }, E: { x: 1, y: 0 }, SE: { x: 1, y: -1 }, S: { x: 0, y: -1 }, SW: { x: -1, y: -1 }, W: { x: -1, y: 0 }, NW: { x: -1, y: 1 } };
const SPEED: Record<string, number> = { dead: 1, light: 2, medium: 3, heavy: 4 };
const DENSITY: Record<string, number> = { light: 2, medium: 3, heavy: 4 };
const TYPE: Record<string, string> = { rain: "RAIN", snow: "SNOW", cloud: "CLOUD" };

/* The tools' weather as the extension's numbers. Both mean the same by a direction: the way the
   weather blows, as the extension's arrows show it (N blows up the map). */
export function toOwl(w: Wx): Owl | null {
  const type = TYPE[w.sky || "clear"]; if (!type) return null;
  const to = VEC[w.dir || "N"] || VEC.N;
  return { type, density: DENSITY[w.lvl || "light"] || 2, speed: SPEED[w.wind || "light"] || 2, direction: { x: to.x, y: to.y } };
}
/* And back: the extension's numbers as the tools' words (only rain, snow and cloud mean anything to the tools). */
export function fromOwl(o: Owl | null): Wx | null {
  if (!o) return { sky: "clear" };
  const sky = o.type === "RAIN" ? "rain" : o.type === "SNOW" ? "snow" : o.type === "CLOUD" ? "cloud" : null; if (!sky) return null;
  const d = Number(o.density ?? 3), s = Number(o.speed ?? 1);
  const lvl = d >= 4 ? "heavy" : d === 3 ? "medium" : "light";
  const wind = s >= 4 ? "heavy" : s === 3 ? "medium" : s === 2 ? "light" : "dead";
  const v = o.direction || { x: -1, y: -1 }, ang = Math.atan2(v.x, v.y) * 180 / Math.PI;   // the way it blows, clockwise from north
  const dir = DIRS[((Math.round(ang / 45) % 8) + 8) % 8];
  return { sky, lvl, wind, dir };
}
/* Running with the wind, against it, or across it: the bow's heading (clockwise from north) against
   the way the wind blows. Within 45 degrees counts. */
export function facingOf(heading: number, dir: string): "with" | "against" | "across" {
  const toward = DIRS.indexOf(dir) * 45, from = (toward + 180) % 360;
  const off = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d); };
  return off(heading, toward) <= 45 ? "with" : off(heading, from) <= 45 ? "against" : "across";
}

