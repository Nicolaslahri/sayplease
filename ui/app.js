// Start, the wallet with its list, moving around, and waiting for questions.
import { call, shown, used } from "./bridge.js";
import { h, fill, icon, iconBtn, btn, tile, sr, hideAll, oops, plain, many } from "./dom.js";
import { setupView, unlockView } from "./entry.js";
import { itemPage, editPage } from "./item.js";
import { pages } from "./pages.js";
import { showQuestion, closeQuestion } from "./ask.js";

const root = document.getElementById("root");
const FILTERS = [["all", "All"], ["login", "Logins"], ["card", "Cards"], ["note", "Notes"], ["key", "Keys"]];
const NAV = [["list", "Wallet", "wallet"], ["health", "Check-up", "shield"], ["activity", "Activity", "pulse"], ["settings", "Settings", "gear"]];

const state = { view: null, items: [], filter: "all", search: "", route: { page: "list" }, asked: false };
let ui = null, poll = 0, ticks = 0, seq = 0, busy = false, waiting = null;

export const app = {
  state,
  go, reload, lock, enter,
  dirty: null, // set by a form with unsaved changes
};

async function start() {
  let view = "unlock";
  try {
    view = (await call("open")).view;
    state.asked = view === "ask";
    if (state.asked && (await call("status")).locked) view = "unlock";
  } catch (e) { oops(e); }
  state.view = view;
  if (view === "setup") setupView(root, app);
  else if (view === "unlock") await showUnlock();
  else if (view === "ask") { fill(root); startPolling(); await tick(); }
  else await enter();
  await document.fonts.ready;
  document.hidden ? shown() : requestAnimationFrame(() => shown());   // the window only appears once we say so
}

// While locked, a waiting question still says who asks and for which address.
async function askedWhileLocked() {
  try { return await call("request"); } catch { return null; }
}

async function showUnlock() {
  stopPolling();
  hideAll();
  closeQuestion();
  app.dirty = null;
  ui = null;
  state.view = "unlock";
  state.items = [];
  const q = await askedWhileLocked();
  if (state.view !== "unlock") return;
  waiting = unlockView(root, app, q);
  poll = setInterval(async () => {
    const next = await askedWhileLocked();
    if (state.view === "unlock") waiting(next);
  }, 1000);
}

async function lock() {
  try { await call("lock"); } catch (e) { return oops(e); }
  state.route = { page: "list" };
  await showUnlock();
}

// Called once the wallet is open.
async function enter() {
  stopPolling();
  state.route = { page: "list" };
  state.search = "";
  if (state.asked) { // opened only for a question
    state.view = "ask";
    fill(root);
    startPolling();
    return tick();
  }
  state.view = "main";
  build();
  await reload();
  await go({ page: "list" }, true);
  startPolling();
  await tick();
}

function startPolling() { stopPolling(); poll = setInterval(tick, 1000); }
function stopPolling() { clearInterval(poll); poll = 0; }

async function tick() {
  if (busy) return;
  busy = true;
  try {
    // The engine may lock by itself.
    if (++ticks % 3 === 0 && (await call("status")).locked) return await showUnlock();
    const q = await call("request");
    if (!poll) return;
    if (q) showQuestion(q, answered);
    else if (state.view === "ask") nothingWaiting();
    else closeQuestion(true);
  } catch {
    try { if ((await call("status")).locked) await showUnlock(); } catch { /* engine away: try again */ }
  } finally { busy = false; }
}

// The window was opened for a question that is gone (the helper gave up, or it took too long).
function nothingWaiting() {
  closeQuestion();
  stopPolling();
  fill(root, h("main", { class: "center" }, h("div", { class: "gone" },
    icon("sayplease", "mark large"), h("p", null, "No question is waiting any more."),
    btn("Close", { onclick: () => call("close").catch(oops) }))));
}

async function answered() {
  if (!state.asked) { await reload(); if (state.route.page === "activity") go(state.route, true); return; }
  stopPolling();
  try { await call("close"); } catch (e) { oops(e); }
  fill(root, h("main", { class: "center" }, h("p", { class: "muted" }, "Done. You can close this window.")));
}

function build() {
  const search = h("input", {
    type: "search", id: "search", placeholder: "Search", autocomplete: "off", spellcheck: "false", "aria-label": "Search your wallet",
    oninput: () => { state.search = search.value; if (state.route.page !== "list") go({ page: "list" }); renderList(); },
    onkeydown: (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); ui.list.querySelector(".row")?.focus(); }
      if (e.key === "Enter") ui.list.querySelector(".row")?.click();
      if (e.key === "Escape") { search.value = state.search = ""; renderList(); }
    },
  });
  const filters = h("div", { class: "filters", role: "group", "aria-label": "Show" },
    FILTERS.map(([k, label]) => h("button", { type: "button", "data-k": k, "aria-pressed": String(k === state.filter), onclick: () => {
      state.filter = k;
      for (const b of filters.children) b.setAttribute("aria-pressed", String(b.dataset.k === k));
      renderList();
    } }, label)));
  const menu = h("div", { class: "menu", role: "menu", hidden: true },
    [["login", "Login", "passkey"], ["card", "Card", "card"], ["note", "Note", "note"], ["key", "Key", "key"]].map(([kind, label, ic]) =>
      h("button", { type: "button", role: "menuitem", onclick: () => { showMenu(false); go({ page: "edit", kind }); } }, icon(ic), label)));
  const adder = btn("Add", { class: "primary", id: "add", "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => showMenu(menu.hidden) }, "plus");
  function showMenu(on) { menu.hidden = !on; adder.setAttribute("aria-expanded", String(on)); if (on) menu.firstChild.focus(); }
  menu.addEventListener("keydown", (e) => {
    const all = [...menu.children], i = all.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); all[(i + all.length - 1) % all.length].focus(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); showMenu(false); adder.focus(); }
  });
  menu.addEventListener("focusout", (e) => { if (!menu.contains(e.relatedTarget) && e.relatedTarget !== adder) showMenu(false); });

  const list = h("div", { class: "list", onkeydown: (e) => {
    const rows = [...list.querySelectorAll(".row")], i = rows.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); rows[i + 1]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); i > 0 ? rows[i - 1].focus() : search.focus(); }
  } });
  const nav = h("nav", { class: "tabs", "aria-label": "Sections" }, NAV.map(([page, label, ic]) =>
    h("button", { type: "button", "data-page": page, onclick: () => go({ page }) }, icon(ic), h("span", null, label))));
  const side = h("section", { class: "side", "aria-label": "Wallet" },
    h("header", { class: "bar" },
      h("div", { class: "find" }, icon("search"), search),
      h("div", { class: "adder" }, adder, menu),
      iconBtn("lock", "Lock now", { onclick: lock })),
    filters, list, nav);
  const pane = h("main", { class: "pane" });
  const shell = h("div", { class: "shell" }, side, pane);
  fill(root, shell);
  ui = { shell, side, pane, list, search, nav };
}

async function reload() {
  if (!ui) return;
  try { state.items = (await call("list")).items; renderList(); } catch (e) { oops(e); }
}

function row(it) {
  const attention = it.weak || it.reused;
  const marks = h("span", { class: "marks" },
    it.passkeys > 0 && h("span", { title: "Has a passkey" }, icon("passkey"), sr("Has a passkey")),
    it.code && h("span", { title: "Has a code" }, icon("code"), sr("Has a code")),
    attention && h("span", { class: "bad", title: "Needs attention" }, icon("warn"), sr("Needs attention")));
  const sub = it.user || (it.kind === "card" ? "Card" : it.kind === "note" ? "Note" : it.kind === "key" ? "Key" : it.sites?.[0] || "No user name");
  return h("button", { type: "button", class: "row", "data-id": it.id, "aria-current": state.route.id === it.id ? "true" : false, onclick: () => go({ page: "item", id: it.id }) },
    tile(it), h("span", { class: "who" }, h("span", { class: "name" }, plain(it.name)), h("span", { class: "sub" }, plain(sub))), marks);
}

function renderList() {
  const q = state.search.trim().toLowerCase();
  const items = state.items
    .filter((it) => state.filter === "all" || it.kind === state.filter)
    .filter((it) => !q || [it.name, it.user, ...(it.sites || [])].some((s) => (s || "").toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const top = ui.list.scrollTop;
  if (!items.length) {
    const kind = { login: "logins", card: "cards", note: "notes", key: "keys" }[state.filter];
    fill(ui.list, h("div", { class: "empty" },
      icon("sayplease", "mark"),
      h("h2", null, q ? "Nothing found" : kind ? `No ${kind} yet` : "Your wallet is empty"),
      h("p", null, q ? `No name, user name or address has “${state.search.trim()}” in it.` : "Press Add to put something in."),
      !q && !kind && btn("Bring logins over", { onclick: () => go({ page: "import" }) })));
    return;
  }
  const group = (title, rows) => rows.length > 0 && [title && h("h2", { class: "group" }, title), rows.map(row)];
  const fav = items.filter((i) => i.fav), rest = items.filter((i) => !i.fav);
  fill(ui.list, q || !fav.length
    ? group(q ? many(items.length, "result") : null, items)
    : [group("Favourites", fav), group(rest.length ? "Everything else" : null, rest)]);
  ui.list.scrollTop = top;
}

async function go(route, force) {
  if (!ui) return;
  if (app.dirty && !force) return app.dirty(() => { app.dirty = null; go(route); });
  app.dirty = null;
  hideAll();
  const mine = ++seq;
  const wide = matchMedia("(min-width: 860px)").matches;
  const was = state.route;
  state.route = route;
  // Back from a login goes to the check-up if that is where it was opened.
  if (was.page === "health" && route.page === "item") state.from = "health";
  else if (was.page === "list" || route.page === "list") state.from = null;
  let node = null;
  try {
    if (route.page === "item") node = await itemPage(route.id, app);
    else if (route.page === "edit") node = await editPage(route, app);
    else if (route.page !== "list") node = await pages[route.page](app);
  } catch (e) { oops(e); state.route = was; return; }
  if (mine !== seq || !ui) return;
  const section = { health: "health", activity: "activity", settings: "settings", import: "settings", chrome: "settings", bin: "settings" }[route.page] || "list";
  for (const b of ui.nav.children) b.setAttribute("aria-current", b.dataset.page === section ? "page" : "false");
  ui.shell.classList.toggle("open", route.page !== "list");
  ui.shell.classList.toggle("deep", ["item", "edit", "import", "chrome", "bin"].includes(route.page));
  const fresh = was.page !== route.page || was.id !== route.id;
  if (!node) node = h("div", { class: "rest" }, icon("sayplease", "mark"), h("p", null, state.items.length ? "Pick something on the left, or just start typing." : "Nothing here yet."));
  if (fresh) node.classList.add("enter");
  const at = ui.pane.scrollTop;
  fill(ui.pane, node);
  ui.pane.scrollTop = fresh ? 0 : at;
  for (const r of ui.list.querySelectorAll(".row")) r.toggleAttribute("aria-current", r.dataset.id === route.id);
  if (document.getElementById("over").firstChild) return;
  if (route.page !== "list") (node.querySelector("[autofocus]") || node.querySelector("h1"))?.focus({ preventScroll: true });
  else if (!wide && was.page !== "list") (ui.list.querySelector(`[data-id="${CSS.escape(was.id || "")}"]`) || ui.search).focus({ preventScroll: true });
  else ui.search.focus({ preventScroll: true });
}

document.addEventListener("keydown", (e) => {
  used();
  if (state.view !== "main" || !ui || document.getElementById("over").firstChild) return;
  const t = e.target, typing = t.matches?.("input, textarea, select");
  if (e.key === "Escape" && !e.defaultPrevented && state.route.page !== "list" && !typing) return go({ page: "list" });
  if (!typing && state.route.page !== "edit" && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) ui.search.focus(); // the letter lands in the search box
  if ((e.ctrlKey || e.metaKey) && e.key === "f") { e.preventDefault(); ui.search.focus(); }
});
document.addEventListener("click", () => used(), true);

start();
