// The frame every page stands in, and what a page shows when there is nothing yet.
import { h, icon } from "./dom.js";
import { back } from "./item.js";

const INSIDE = ["Bin", "Connect Chrome", "Bring logins over", "Change the passphrase", "A new recovery key", "Linked apps"]; // reached through Settings
export const shell = (app, title, ...kids) => h("article", { class: "page" },
  h("div", { class: "page-top" }, back(app, INSIDE.includes(title) ? { page: "settings" } : undefined)), h("h1", { tabindex: "-1" }, title), kids);
export const nothing = (title, text, ...kids) => h("div", { class: "empty" }, icon("sayplease", "mark large"), h("h2", null, title), h("p", null, text), kids);
