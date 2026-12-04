/* Which windows in the room are really running these tools right now.
   Owlbear can keep a closed window in the party list for a while, and a window still on an
   older copy of the extension never answers. Electing one of those as the keeper leaves
   nobody doing the work, so every window says "here" every few seconds, and only windows
   heard from lately take part in choosing who keeps the fight and the sync. */
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../getPluginId";

const PCH = getPluginId("here");
const FRESH = 25000, BEAT = 8000;
const seen = new Map<string, number>();
const subs: Array<() => void> = [];
let me = "", started: Promise<void> | null = null;

const tell = () => subs.forEach(f => { try { f(); } catch (e) { /* keep going */ } });
const beat = () => OBR.broadcast.sendMessage(PCH, 1, { destination: "REMOTE" }).catch(() => { });

/* Starts listening and saying "here". Resolves once the room has had a moment to answer,
   so the first election already knows who else is about. */
export function startPresence(): Promise<void> {
  if (started) return started;
  started = (async () => {
    me = await OBR.player.getConnectionId();
    OBR.broadcast.onMessage(PCH, ev => {
      const id = ev.connectionId, fresh = !alive(id);
      seen.set(id, Date.now());
      if (fresh) { beat(); tell(); }   // a newcomer: answer at once, and choose again
    });
    beat();
    setInterval(() => {
      beat();
      let gone = false;
      for (const [id, t] of seen) if (Date.now() - t > FRESH) { seen.delete(id); gone = true; }
      if (gone) tell();
    }, BEAT);
    await new Promise(r => setTimeout(r, 2500));
  })();
  return started;
}
export const alive = (id: string) => id === me || Date.now() - (seen.get(id) || 0) < FRESH;
export const onPresence = (f: () => void) => { subs.push(f); };
