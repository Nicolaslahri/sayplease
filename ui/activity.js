// Activity: what was used, when and by whom.
import { call } from "./bridge.js";
import { h, icon, tile, clock, plain } from "./dom.js";
import { shell, nothing } from "./page.js";

function day(t) {
  const d = new Date(t * 1000), days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

// What the engine wrote down, as a sentence. A question that got a no is written with the name of the question.
const IT = { unlocked: "unlocked it", "made the wallet": "made it", changed: "changed it", added: "added it", "filled in": "filled it in", "saved from Chrome": "saved it from Chrome", "ran a command with": "ran a command with it", "said never to save for": "said never to save here" };
export function did(r) {
  const what = IT[r.what] || plain(r.what);
  if (r.ok || /^(tried|asked|wanted|was|pressed)/.test(what)) return what;
  return "wanted to " + what;
}
const host = (s) => plain((s || "").replace(/^https:\/\//, ""));
export async function activity(app) {
  const { rows } = await call("activity");
  if (!rows.length) return shell(app, "Activity", h("div", { class: "sheet quiet-leaf" }, nothing("Nothing happened yet", "Every time a login is used, by you or by a helper, it is written down here.")));
  const groups = new Map();
  for (const r of rows) { const d = day(r.t); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(r); }
  // A sheet for every day, with the day written at its top.
  return shell(app, "Activity", [...groups].map(([d, list]) => h("section", { class: "sheet dayleaf" }, h("h2", { class: "day" }, d), h("ul", { class: "log" }, list.map((r) => happened(app, r))))));
}
export function happened(app, r, when = clock(r.t)) {
    const it = r.name && app.state.items.find((i) => i.name === r.name && (!r.site || !i.sites?.length || i.sites.includes(r.site))) || app.state.items.find((i) => r.name && i.name === r.name);
    const mine = r.who === "you", failed = /^(tried|was|pressed)/.test(r.what), unsure = /not sure/.test(r.what); // "unsure" says itself what is wrong
    const title = r.name ? plain(r.name) : host(r.site);
    const inside = [
      it ? tile(it) : title ? tile({ kind: "login", name: title, sites: r.site ? [r.site] : [] }) : h("span", { class: "tile wallet-tile", "aria-hidden": "true" }, icon("sayplease")),
      h("span", { class: "who" },
        h("span", { class: "name" }, title || "Your wallet"),
        h("span", { class: "sub" }, h("span", { class: mine ? "owner" : "helper" }, mine ? "You" : plain(r.who)), " ", did(r), !r.ok && !unsure && [", ", h("span", { class: "refused" }, failed ? "it did not work" : "you said no")])),
      h("time", null, when)];
    return h("li", null, it ? h("button", { type: "button", class: "row", title: r.site ? host(r.site) : null, onclick: () => app.go({ page: "item", id: it.id }) }, inside) : h("div", { class: "row still", title: r.site ? host(r.site) : null }, inside));
}
