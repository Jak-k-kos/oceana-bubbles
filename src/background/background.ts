// Changed for the Oceana fork, 2026-11-29: paths now sit under the repo's sub-path (BASE_URL) and the Ship's Tools sync is started.
import OBR from "@owlbear-rodeo/sdk";
import startBackground from "./statAttachments";
import startOceanaSync from "../oceana/sync";
import startTracker from "../oceana/trackerbg";
import startLoot from "../oceana/loot";

/**
 * This file represents the background script run when the plugin loads.
 * It creates the context menu items.
 */

OBR.onReady(async () => {
  printVersionToConsole();
  startBackground();
  startOceanaSync();
  startTracker();
  startLoot();
});

function printVersionToConsole() {
  fetch(import.meta.env.BASE_URL + "manifest.json")
    .then((response) => response.json())
    .then((json) =>
      console.log(json["name"] + " - version: " + json["version"]),
    );
}
