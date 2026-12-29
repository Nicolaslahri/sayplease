// Every page beside the list and one login.
import { shell } from "./page.js";
import { health } from "./health.js";
import { activity } from "./activity.js";
import { settings, passphrase, recovery } from "./settings.js";
import { importFlow, chromeSteps } from "./import.js";
import { bin } from "./bin.js";
import { cleanupPage, walkPage } from "./cleanup.js";
import { links } from "./links.js";

export const pages = {
  health, activity, settings, bin, passphrase, recovery, links,
  cleanup: cleanupPage,
  walk: walkPage,
  import: async (app) => shell(app, "Bring logins over", importFlow(app)),
  chrome: async (app) => shell(app, "Connect Chrome", await chromeSteps(null, () => app.go({ page: "settings" }))),
};
