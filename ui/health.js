// Check-up: which logins need a new password.
import { call } from "./bridge.js";
import { h, fill, icon, btn, tile, oops, plain, many } from "./dom.js";
import { stock } from "./brands.js";
import { still, SPRING } from "./fx.js";
import { shell, nothing } from "./page.js";

export async function health(app) {
  const r = await call("health");
  const logins = app.state.items.filter((i) => i.kind === "login");
  if (!logins.length) return shell(app, "Check-up", nothing("Nothing to check yet", "Your logins are looked at here once you have some.", btn("Bring logins over", { class: "primary", onclick: () => app.go({ page: "import" }) })));
  const byId = new Map(app.state.items.map((i) => [i.id, i]));
  const leaked = new Set(r.leaked || []), weak = new Set(r.weak), old = new Set(r.old), noCode = new Set(r.no_code);
  const shares = new Map(r.reused.flatMap((g) => g.map((id) => [id, g])));
  // Every login stands here once, under the worst thing about it; the rest is said beside it.
  const why = (id, skip) => skip === "plain" ? [] : [
    leaked.has(id) && "found in a leak", weak.has(id) && "easy to guess",
    shares.has(id) && (skip === "same" ? "same as " + others(id) : "used somewhere else too"),
    old.has(id) && "not changed since " + new Date(byId.get(id).changed * 1000).toLocaleDateString("en-GB", { month: "long", year: "numeric" })].filter(Boolean);
  const others = (id) => { const o = shares.get(id).filter((x) => x !== id && byId.has(x)).map((x) => plain(byId.get(x).name)); return o.length > 2 ? `${o[0]} and ${o.length - 1} more` : o.join(" and "); };
  const sentence = (list) => { const t = list.join(", "); return t ? t[0].toUpperCase() + t.slice(1) : ""; };
  const line = (id, skip) => {
    const it = byId.get(id);
    return h("button", { type: "button", class: "row", onclick: () => app.go({ page: "item", id }) },
      tile(it), h("span", { class: "who" }, h("span", { class: "name" }, plain(it.name)), h("span", { class: "sub" }, sentence(why(id, skip)) || plain(it.user || ""))), icon("next"));
  };
  // Long lists show a few rows; the rest on request, so the page stays short.
  const few = (rows, what = "") => {
    if (rows.length <= 6) return rows;
    const more = btn(`Show all ${rows.length}${what && " " + what}`, { class: "quiet small-btn", onclick: () => { const next = rows[5]; more.replaceWith(...rows.slice(5)); (next.matches("button") ? next : next.querySelector("button")).focus(); } });
    return [rows.slice(0, 5), more];
  };
  const known = (ids) => ids.filter((id) => byId.has(id));
  const bad = known([...new Set([...r.leaked || [], ...r.weak])]);
  const seen = new Set(bad);
  const groups = r.reused.map(known).filter((g) => g.length > 1);
  const twice = groups.flat().filter((id) => !seen.has(id)); twice.forEach((id) => seen.add(id));
  const aged = known(r.old).filter((id) => !seen.has(id)); aged.forEach((id) => seen.add(id));
  const bare = known(r.no_code);
  const n = bad.length + twice.length + aged.length;

  const calm = !n, crowd = logins.length > 60; // a crowd: only the ones that need something, and a number for the rest
  const fine = logins.length - n;
  const picture = crowd && !calm ? piles([bad, twice, aged], fine) : wallet({ logins, byId, parts: [bad, twice, aged], fine, crowd, calm });
  const section = (cls, title, text, ...kids) => h("section", { id: "cu-" + cls }, h("h2", { tabindex: "-1" }, cls && glyph(cls), title), text && h("p", { class: "muted small cu-why" }, text), kids);
  const sheet = (...kids) => h("div", { class: "sheet cu-rows" }, kids);
  const names = (g) => { const t = g.map((id) => plain(byId.get(id).name)); return t.length > 3 ? `${t[0]}, ${t[1]} and ${t.length - 2} more` : t.slice(0, -1).join(", ") + " and " + t.at(-1); };

  const note = h("p", { class: "muted small", role: "status" }, app.state.leakNote || "Only the first five characters of a scrambled form of each password leave this computer.");
  const look = btn("Look them up", { onclick: async () => {
    look.disabled = true; look.lastChild.textContent = "Looking";
    note.textContent = "This can take a minute.";
    try {
      const got = await call("leaks");
      await app.reload();
      app.state.leakNote = `${many(got.checked, "password")} looked up. ${got.found.length ? `${got.found.length} found in a leak.` : "None was found in a leak."}${got.failed ? ` ${got.failed} could not be looked up. Try again later.` : ""}`;
      if (app.state.route.page === "health") await app.go({ page: "health" }, true);
      document.querySelector("#leaks button")?.focus({ preventScroll: true });
    } catch (e) { look.disabled = false; look.lastChild.textContent = "Look them up"; note.textContent = app.state.leakNote || ""; oops(e); }
  } });
  const bareBox = h("div", { class: "fold-body", hidden: true });
  const bareFold = bare.length > 0 && h("button", { type: "button", class: "fold", "aria-expanded": "false", onclick: () => {
    if (!bareBox.childElementCount) fill(bareBox, h("p", { class: "muted small" }, "Turn on codes at the site, then save the setup key here."), few(bare.map((id) => line(id, "plain"))));
    bareBox.hidden = !bareBox.hidden; bareFold.setAttribute("aria-expanded", String(!bareBox.hidden));
  } }, icon("next"), h("span", null, `${many(bare.length, "login")} without a code`));

  const door = h("button", { type: "button", class: "door", id: "to-cleanup", onclick: () => app.go({ page: "cleanup", from: "health" }) },
    icon("broom"), h("span", null, h("strong", null, "Clean up your logins"), h("small", null, crowd && !calm ? "Bin what you don't use. Then far fewer need a new password." : "Put doubles together, bin the rest.")), icon("next"));
  const page = shell(app, !n ? "All your passwords are good" : crowd && bad.length ? `${many(bad.length, "password")} to change first` : `${many(n, "login")} ${n === 1 ? "needs" : "need"} a new password`,
    picture, crowd && !calm && door,
    bad.length > 0 && section("bad", "Change these first", null, sheet(few(bad.map((id) => line(id))))),
    groups.some((g) => g.some((id) => !bad.includes(id))) && section("twice", "Same password", "If one site leaks it, the others are open too.",
      few(groups.map((g) => h("div", { class: "sheet cu-rows cu-shared" }, (groups.length > 1 || g.length > 3) && h("p", { class: "small muted" }, names(g)), few(g.map((id) => line(id, "same"))))), "groups")),
    aged.length > 0 && section("aged", "Old", null, sheet(few(aged.map((id) => line(id))))),
    h("section", { id: "leaks", class: "sheet cu-leaks" }, h("div", null, h("h2", null, "Was any password leaked?"), note), look),
    bareFold && h("section", { class: "sheet cu-rows cu-bare" }, bareFold, bareBox),
    !(crowd && !calm) && door);
  if (calm) page.classList.add("cu-calm");
  return page;
}

// The mark of a part, the same in the picture, under it and at its heading: a card standing this high.
const glyph = (cls) => h("span", { class: "cu-glyph " + cls, "aria-hidden": "true" }, h("i"));

// Hundreds of logins: one card for each part, in a colour that means it, with its number. Pressed, it goes to its list.
function piles(parts, fine) {
  const card = (cls, k, word) => {
    if (!k) return null;
    const words = [h("strong", null, String(k)), h("span", null, word)];
    if (cls === "fine") return h("div", { class: "cu-pile fine" }, words);
    return h("button", { type: "button", class: "cu-pile " + cls, onclick: () => { const s = document.getElementById("cu-" + cls); s?.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); s?.querySelector("h2").focus({ preventScroll: true }); } }, words);
  };
  const el = h("div", { class: "cu-wallet crowd", role: "group", "aria-label": "Your passwords in numbers" },
    h("div", { class: "cu-piles" }, card("bad", parts[0].length, "easy to guess or leaked"), card("twice", parts[1].length, "same password twice"), card("aged", parts[2].length, "old"), card("fine", fine, "good")),
    h("div", { class: "cu-pocket" }, h("p", { class: "cu-all" }, parts[0].length ? "Start with the red ones." : parts[1].length ? "Start with the yellow ones." : "Only old ones left.")));
  if (!still()) requestAnimationFrame(() => el.querySelectorAll(".cu-pile").forEach((c, k) => c.animate([{ translate: `0 ${c.offsetHeight - 26}px` }, { translate: "0 0" }], { duration: 360, delay: 180 + k * 40, easing: SPRING, fill: "backwards" })));
  return el;
}

// Every login is a small card standing in the pocket. The higher it sticks out, the sooner it needs you.
// When nothing is wrong the cards are held open like a hand.
function wallet({ logins, byId, parts, fine, crowd, calm }) {
  const [bad, twice, aged] = parts;
  const needy = new Set(parts.flat());
  const good = logins.filter((i) => !needy.has(i.id));
  const KINDS = ["bad", "twice", "aged", "fine"];
  const lists = [...parts.map((ids) => ids.map((id) => byId.get(id))), crowd ? [] : good];
  const card = (it) => stock(h("i", null, (calm || logins.length <= 24) && h("b", null, (Array.from((it.name || "?").trim())[0] || "?").toUpperCase())), it);
  let cards;
  if (calm) {
    const hand = logins.slice(0, logins.length > 40 ? 13 : 40), mid = (hand.length - 1) / 2;
    const step = Math.min(8, 44 / Math.max(1, mid * 2)), apart = Math.min(11, 110 / Math.max(1, mid * 2));
    cards = h("div", { class: "cu-hand" }, hand.map((it, i) => {
      const c = card(it);
      c.style.transform = `translateX(${(i - mid) * apart * 3 / 2}px) rotate(${(i - mid) * step}deg)`;
      return c;
    }));
  } else {
    cards = h("div", { class: "cu-cards" }, lists.map((list, k) => {
      if (!list.length) return null;
      const run = h("span", { class: "cu-run " + KINDS[k] }, list.map(card));
      run.style.flex = `${list.length} 1 0`;
      run.style.maxWidth = list.length * 34 + "px";
      return run;
    }));
  }
  const said = [[bad.length, "to change first"], [twice.length, "shared"], [aged.length, "old"]];
  const key = calm ? h("p", { class: "cu-all" }, icon("check"), many(logins.length, "good one"))
    : h("ul", { class: "cu-key" }, said.map(([k, word], i) => k > 0 && h("li", null, glyph(KINDS[i]), `${k} ${word}`)),
      fine > 0 && h("li", null, glyph("fine"), crowd ? `and ${many(fine, "good one")}` : `${fine} good`));
  const el = h("div", { class: "cu-wallet" + (calm ? " calm" : ""), role: "img", "aria-label": `${logins.length} logins: ${bad.length} to change now, ${twice.length} with a shared password, ${aged.length} old` },
    cards, h("div", { class: "cu-pocket" }, key));
  if (!still()) requestAnimationFrame(() => arrive(el, calm));
  return el;
}

// The ones that need you are pulled up out of the pocket; a good hand opens.
function arrive(el, calm) {
  const opts = (i) => ({ duration: 360, delay: 180 + i * 25, // once the page has arrived
    easing: SPRING, fill: "backwards" });
  if (calm) el.querySelectorAll(".cu-hand i").forEach((c) => c.animate([{ transform: "none" }, { transform: c.style.transform }], opts(0)));
  else el.querySelectorAll(".cu-run:not(.fine)").forEach((run, k) => run.animate([{ translate: `0 ${run.offsetHeight - 26}px` }, { translate: "0 0" }], opts(k + 1)));
}
