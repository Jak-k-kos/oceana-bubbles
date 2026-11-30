/* The Ship's Tools ledger on Firebase: the same project and the same public settings as the site's
   tools (static/tools/config.js). Nothing secret lives here; the database rules decide what may be written. */
import { initializeApp, FirebaseApp } from "firebase/app";
import { getDatabase, ref, onValue, get, update, Database } from "firebase/database";

const CONFIG = {
  apiKey: "AIzaSyB4HT_DyuZdUkYlXXGJA3OXxOTcSC161PA",
  authDomain: "oceana-ad350.firebaseapp.com",
  databaseURL: "https://oceana-ad350-default-rtdb.firebaseio.com",
  projectId: "oceana-ad350",
  appId: "1:985719043072:web:4911dae8ca70a8978314e5",
};

let app: FirebaseApp | null = null;
let db: Database | null = null;
function base() {
  if (!db) { app = initializeApp(CONFIG, "oceana-bubbles"); db = getDatabase(app); }
  return db;
}
export const watch = (path: string, f: (v: any) => void) => onValue(ref(base(), path), s => f(s.val()), e => console.error("[Oceana Bubbles]", e));
export const read = async (path: string) => (await get(ref(base(), path))).val();
// Writes go in one update with the record's revision raised, so the tools see the change as theirs to reckon with.
export async function write(recordPath: string, changes: Record<string, number>) {
  const rec = await read(recordPath);
  const rev = rec && typeof rec._rev === "number" ? rec._rev : 0;
  const u: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(changes)) u[recordPath + "/" + k] = v;
  u[recordPath + "/_rev"] = rev + 1;
  await update(ref(base()), u);
}
