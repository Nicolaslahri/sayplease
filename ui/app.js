// Start, the wallet with its list, moving around, and waiting for questions.
import { call, shown, used } from "./bridge.js";
import { h, fill, icon, iconBtn, btn, tile, sr, hideAll, oops, toast, plain, many, menuUnder, copy, ago, pageLeft } from "./dom.js";
import { setupView, unlockView, renewView } from "./entry.js";
import { itemPage, confirmLine } from "./item.js";
import { editPage } from "./edit.js";
import { pages } from "./pages.js";
import { did } from "./activity.js";
import { showQuestion, closeQuestion } from "./ask.js";
import { stock, deal } from "./brands.js";
import { settle, snapshot, ghost, lift, rise, rectOf, run, still, OUT, IN } from "./fx.js";
import { restack, drawOut, slideBack, putAway, takeOut } from "./fx-stack.js";
import { walletArt, closeWallet } from "./fx-wallet.js";

const root = document.getElementById("root");
const FILTERS = [["all", "All"], ["login", "Logins"], ["card", "Cards"], ["note", "Notes"], ["key", "Keys"]];
const NAV = [["list", "Wallet", "wallet"], ["health", "Check-up", "shield"], ["activity", "Activity", "pulse"], ["settings", "Settings", "gear"]];

const state = { view: null, items: [], filter: "all", search: "", sort: "name", attention: false, sel: null, anchor: null, route: { page: "list" }, asked: false };
const left = {}; // page → where it was left
let ui = null, poll = 0, ticks = 0, seq = 0, busy = false, waiting = null;

export const app = {
  state,
  go, reload, lock, enter,
  renew: () => { app.rest(); renewView(root, app); },
  rest: () => { stopPolling(); state.view = "setup"; },
  dirty: null, // set by a form with unsaved changes
  keys: null, // set by a page that takes the keyboard for itself
};

async function start() {
  let view = "unlock", renew = false;
  try {
    ({ view, renew } = await call("open"));
    state.asked = view === "ask";
    if (state.asked && (await call("status")).locked) view = "unlock";
    if (view === "unlock" && await askedWhileLocked()) state.asked = true; // opened for a question: after the unlock only that, then closed
  } catch (e) { oops(e); }
  state.view = view;
  if (view === "setup") setupView(root, app);
  else if (view === "unlock") await showUnlock();
  else if (view === "ask") { fill(root); startPolling(); await tick(); }
  else if (renew) renewView(root, app);
  else await enter();
  await Promise.all([document.fonts.ready, document.fonts.load('15px "SayPlease Mono"')]); // or the first hidden password would blink
  document.hidden ? shown() : requestAnimationFrame(() => shown());   // the window only appears once we say so
}

// While locked, a waiting question still says who asks and for which address.
async function askedWhileLocked() {
  try { return await call("request"); } catch { return null; }
}

// pressed: the owner pressed Lock. A wallet that locks by itself shows nothing of itself any more, not even on its way out.
async function showUnlock(pressed = false) {
  stopPolling();
  hideAll();
  settle();
  closeQuestion();
  app.dirty = app.keys = null;
  ui = null;
  state.sel = null;
  state.view = "unlock";
  state.items = [];
  for (const k in left) delete left[k]; // no names stay behind
  const [q, st] = await Promise.all([askedWhileLocked(), call("status").catch(() => null)]);
  if (state.view !== "unlock") return;
  waiting = unlockView(root, app, q, pressed, !!st?.stay_possible);
  poll = setInterval(async () => {
    const next = await askedWhileLocked();
    if (state.view === "unlock") waiting(next);
  }, 1000);
}

async function lock() {
  if (app.dirty?.guard) return app.dirty(() => { app.dirty = null; lock(); });
  try { await call("lock"); } catch (e) { return oops(e); }
  state.route = { page: "list" };
  await showUnlock(true);
}

// Called once the wallet is open.
async function enter(opened) {
  stopPolling();
  state.route = { page: "list" };
  state.search = "";
  state.attention = false;
  state.sel = null;
  state.leakNote = "";
  if (state.asked) { // opened only for a question: it takes the place of the lock without an empty moment
    state.view = "ask";
    state.settled = true; // until a question really shows: "always" may have answered it with the unlock
    startPolling();
    await tick();
    if (document.getElementById("over").firstChild) fill(root);
    return;
  }
  state.view = "main";
  build();
  await reload();
  await go({ page: "list" }, true);
  opened?.(); // the unlock page's own movement ends in the list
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
    if (q) { state.settled = false; showQuestion(q, answered, { calm: !!root.querySelector(".entry.asked") }); }
    else if (state.view === "ask") state.settled ? await answered("Nothing left to answer") : nothingWaiting();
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
    icon("sayplease", "mark large"), h("h1", null, "No question is waiting"), h("p", { class: "muted" }, "The helper stopped asking."),
    btn("Close", { onclick: () => call("close").catch(oops) }))));
}

// said: what the answer was, in words. wait: how long the card still needs until it is handed over.
async function answered(said, wait = 0) {
  if (!state.asked) { toast(said, { seconds: 4 }); await reload(); if (state.route.page === "activity") go(state.route, true); return; }
  stopPolling();
  const art = walletArt();
  const last = () => { fill(root, h("main", { class: "center" }, h("div", { class: "gone" }, art, h("h1", null, said), h("p", { class: "muted" }, "You can close this window.")))); };
  if (wait) await new Promise((ok) => setTimeout(ok, wait));
  last();
  try { await call("close"); } catch (e) { oops(e); }
}

function build() {
  const search = h("input", {
    type: "search", id: "search", placeholder: "Search", autocomplete: "off", spellcheck: "false", "aria-label": "Search your wallet",
    oninput: () => { state.search = search.value; if (state.route.page !== "list") go({ page: "list" }); shuffle(); },
    onkeydown: (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); ui.list.querySelector(".row")?.focus(); }
      if (e.key === "Enter") ui.list.querySelector(".row")?.click();
      if (e.key === "Escape" && search.value) { search.value = state.search = ""; shuffle(); }
    },
  });
  const clear = iconBtn("close", "Empty the search", { class: "clear", onclick: () => { search.value = state.search = ""; shuffle(); search.focus(); } });
  const filters = h("div", { class: "filters", role: "group", "aria-label": "Show" },
    FILTERS.map(([k, label]) => h("button", { type: "button", "data-k": k, "aria-pressed": String(k === state.filter), onclick: () => setFilter(k) }, label)));
  function setFilter(k) {
    state.filter = k;
    for (const b of filters.children) b.setAttribute("aria-pressed", String(b.dataset.k === k));
    shuffle();
  }
  const adder = menuUnder(btn("Add", { class: "primary", id: "add" }, "plus"), () =>
    [["login", "Login", "login"], ["card", "Card", "card"], ["note", "Note", "note"], ["key", "Key", "key"]].map(([kind, label, ic]) => ({ label, icon: ic, run: () => go({ page: "edit", kind }) })));

  const list = h("div", { class: "list", onkeydown: (e) => {
    const rows = [...list.querySelectorAll(".row")], i = rows.indexOf(document.activeElement.closest(".row-box")?.querySelector(".row"));
    if (e.key === "Delete" && state.sel?.size) { e.preventDefault(); return ui.selbar.querySelector("[data-bin]")?.click(); }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    if (i < 0) return;
    e.preventDefault();
    const next = rows[i + step];
    if (!next) { if (step < 0) search.focus(); return; }
    if (e.shiftKey) { // Shift and arrows choose as you go
      if (!state.sel) startSelect();
      state.sel.add(rows[i].dataset.id); state.sel.add(next.dataset.id);
      paintSelection();
    }
    (e.shiftKey ? list.querySelector(`[data-id="${CSS.escape(next.dataset.id)}"]`) : next).focus();
  } });
  // Used now and then, so it stays out of the way: the order, only the problems, choosing several.
  const view = menuUnder(iconBtn("view", "Order and choosing", { id: "select" }), () => [
    { title: "Order" },
    ...[["name", "By name"], ["used", "Last used first"], ["changed", "Last changed first"]].map(([v, label]) => ({ label, checked: state.sort === v, run: () => { state.sort = v; shuffle(); } })),
    "-",
    { label: "Only problems", checked: state.attention, run: () => showProblems(!state.attention) },
    { label: state.sel ? "Stop choosing" : "Choose several", run: () => (state.sel ? endSelect() : startSelect()) },
  ]);
  function showProblems(on) { state.attention = on; shuffle(); }
  const nudge = h("button", { type: "button", class: "door nudge", hidden: true, onclick: () => go({ page: "cleanup", from: "list" }) },
    icon("broom"), h("span", null, h("strong", null, "Clean up your logins"), h("small")), icon("next"));
  const selbar = h("div", { class: "selbar", hidden: true });
  const nav = h("nav", { class: "tabs", "aria-label": "Sections" }, NAV.map(([page, label, ic]) =>
    h("button", { type: "button", "data-page": page, onclick: () => go({ page }) }, icon(ic), h("span", null, label))));
  const side = h("section", { class: "side", "aria-label": "Wallet" },
    h("header", { class: "bar" },
      h("div", { class: "find" }, icon("search"), search, clear),
      adder,
      iconBtn("lock", "Lock now", { onclick: lock })),
    h("div", { class: "views" }, filters, view), list, selbar, nav);
  const pane = h("main", { class: "pane" });
  const shell = h("div", { class: broad.matches ? "shell" : "shell one" }, side, pane);
  fill(root, shell);
  ui = { shell, side, pane, list, search, nav, nudge, selbar, select: view.firstChild, setFilter, showProblems };
}

// One column in a narrow window, and as long as there is nothing to list; else the list with the page beside it.
const broad = matchMedia("(min-width: 860px)");
function layout() {
  if (!ui) return;
  ui.shell.classList.toggle("none", !state.items.length);
  ui.shell.classList.toggle("one", !broad.matches || !state.items.length);
}
broad.addEventListener("change", layout);

async function reload(moving) {
  if (!ui) return;
  try {
    state.items = (await call("list")).items;
    if (state.sel) for (const id of state.sel) if (!state.items.some((i) => i.id === id)) state.sel.delete(id);
    moving ? restack(ui.list, () => renderList()) : renderList();
    nudge();
  } catch (e) { oops(e); }
}

// One line above the list, only when there is really something to tidy.
async function nudge() {
  let c;
  try { c = await call("cleanup"); } catch { return; }
  if (!ui) return;
  const extra = [...c.same, ...c.versions].reduce((n, g) => n + g.ids.length - 1, 0);
  ui.much = extra + c.no_user.length + c.local.length >= 10 || c.left >= 30;
  ui.nudge.querySelector("small").textContent = [extra && many(extra, "double"), c.left && `${c.left} to look at`].filter(Boolean).join(", ");
  showNudge();
}
function showNudge() {
  ui.nudge.hidden = !ui.much || ["health", "cleanup"].includes(state.route.page) || !!state.sel || !!state.search || state.attention || !["all", "login"].includes(state.filter);
}

const KIND = { login: "Login", card: "Card", note: "Note", key: "Key" };
function row(it, i) {
  const attention = it.weak || it.reused || it.leaked;
  const bad = it.leaked ? "Found in a leak" : it.weak ? "Easy to guess" : "Same password somewhere else";
  const marks = attention && h("span", { class: "marks", title: bad }, icon("warn"), sr(bad));
  const sub = it.user || (it.kind === "login" ? it.sites?.[0]?.replace(/^https:\/\//, "") || "No user name" : KIND[it.kind]);
  const open = (e) => (state.sel || e.shiftKey || e.ctrlKey || e.metaKey ? choose(it.id, e) : go({ page: "item", id: it.id }));
  const kind = it.kind !== "login" && icon(it.kind, "kind");
  const box = h("div", { class: "row-box", onpointerenter: () => quick(box, it), onfocusin: () => { quick(box, it); here(box.firstChild); } },
    stock(h("button", { type: "button", tabindex: "-1", class: "row" + (i === 0 && state.search.trim() ? " hit" : ""), "data-id": it.id, "aria-current": state.route.id === it.id ? "true" : false, role: state.sel && "checkbox", "aria-checked": state.sel && String(state.sel.has(it.id)), onclick: open },
      h("span", { class: "who" }, h("span", { class: "name", title: it.name.length > 28 ? plain(it.name) : null }, plain(it.name)), h("span", { class: "sub" }, plain(sub))), marks || kind), it));
  return box;
}
// The list is one stop for the Tab key; the arrows go through it.
function here(r) {
  if (!r || r.tabIndex === 0) return;
  for (const o of ui.list.querySelectorAll('.row[tabindex="0"]')) o.tabIndex = -1;
  r.tabIndex = 0;
}
// What is done most often, without opening the login. Built only for the row that is pointed at.
function quick(box, it) {
  for (const o of root.querySelectorAll(".quick")) if (!o.parentNode.matches(":hover, :focus-within")) o.remove(); // never more stops for the Tab key than the row in use has
  if (state.sel || box.querySelector(".quick") || it.kind === "note") return;
  const [field, name] = { login: ["password", "Password"], card: ["number", "Card number"], key: ["secret", "Key"] }[it.kind];
  box.append(stock(h("span", { class: "quick" },
    it.kind === "login" && it.sites?.length > 0 && iconBtn("open", "Open the site and fill in", { onclick: () => call("open_site", { id: it.id, fill: true }).then(() => toast("Opening in Chrome.", { seconds: 3 }), oops) }),
    iconBtn("copy", `Copy ${name.toLowerCase()}`, { onclick: () => copy(it.id, field, name) })), it));
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
const SORT = { name: byName, used: (a, b) => (b.used || 0) - (a.used || 0) || byName(a, b), changed: (a, b) => (b.changed || 0) - (a.changed || 0) || byName(a, b) };

function emptyList(q) {
  const one = state.filter === "all" ? "" : state.filter;
  const add = (kind) => btn(`Add a ${kind}`, { class: "primary", onclick: () => go({ page: "edit", kind }) }, "plus");
  if (!state.items.length) return h("div", { class: "empty first" }, walletArt("empty"), h("h2", null, "Your wallet is empty"),
    h("p", null, "Bring your logins over from Chrome, or add one yourself."),
    h("div", { class: "stack" }, btn("Bring logins over", { class: "primary wide", onclick: () => go({ page: "import" }) }), btn("Add a login", { class: "wide", onclick: () => go({ page: "edit", kind: "login" }) })));
  const all = (one || state.attention) && btn("Look in everything", { onclick: () => { state.attention = false; ui.setFilter("all"); ui.search.focus(); } });
  if (q) return h("div", { class: "empty" }, h("h2", null, "Nothing found"), h("p", null, `No ${one || "name, user name or address"} has “${state.search.trim()}” in it.`), all);
  if (state.attention) return h("div", { class: "empty" }, h("h2", null, "No problems here"), all);
  return h("div", { class: "empty" }, h("h2", null, `No ${one}s yet`), add(one));
}

const shuffle = () => restack(ui.list, () => renderList(true));

// A long list has its letters, and they stay in sight while their part scrolls by.
function byLetter(items) {
  const parts = new Map();
  for (const it of items) {
    const c = it.name.trim().normalize("NFD")[0]?.toUpperCase() || "", letter = /\d/.test(c) ? "0 to 9" : /\p{L}/u.test(c) ? c : "Other";
    if (!parts.has(letter)) parts.set(letter, []);
    parts.get(letter).push(it);
  }
  return [...parts];
}

// anew: something else is looked for, so the list starts at its top again.
function renderList(anew) {
  const q = state.search.trim().toLowerCase();
  state.items.length && deal([...state.items].sort(byName)); // every card has its own colour first
  const items = state.items
    .filter((it) => state.filter === "all" || it.kind === state.filter)
    .filter((it) => !state.attention || it.weak || it.reused || it.leaked)
    .filter((it) => !q || [it.name, it.user, ...(it.sites || [])].some((s) => (s || "").toLowerCase().includes(q)))
    .sort(SORT[state.sort]);
  const top = anew ? 0 : ui.list.scrollTop;
  const focused = ui.list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  showNudge();
  layout();
  if (!items.length) {
    fill(ui.list, emptyList(q));
    paintSelection();
    return;
  }
  const group = (title, rows, after) => rows.length > 0 && h("div", { class: "part" }, title && h("div", { class: "group" }, h("h2", null, title), after), h("div", { class: "stack-of" }, rows.map(row)));
  const fav = items.filter((i) => i.fav), rest = items.filter((i) => !i.fav);
  const parted = !q && fav.length && state.sort === "name" && !state.attention;
  // Favourites stay first while searching too: so the order never changes and cards only close up.
  if (state.sort === "name") items.splice(0, items.length, ...fav, ...rest);
  deal(items, true); // … and in this order no two neighbours the same
  ui.list.classList.toggle("slim", items.length > 24); // a long wallet stacks tighter
  fill(ui.list, ui.nudge, !parted && !(rest.length > 24 && !q && state.sort === "name" && !state.attention)
    ? group(state.attention ? `${items.length} with a problem` : q ? many(items.length, "result") : { used: "Last used first", changed: "Last changed first" }[state.sort], items, state.attention && btn("Show all", { class: "quiet small-btn", onclick: () => { ui.showProblems(false); ui.search.focus(); } }))
    : [group("Favourites", fav), rest.length > 24 ? byLetter(rest).map(([letter, rows]) => group(letter, rows)) : group(rest.length ? "Everything else" : null, rest)]);
  ui.list.classList.toggle("long", rest.length > 24);
  ui.list.scrollTop = top;
  here(ui.list.querySelector(`[data-id="${CSS.escape(state.route.id || "")}"]`) || ui.list.querySelector(".row"));
  paintSelection();
  if (focused) ui.list.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

// ---- choosing several ----

const shownIds = () => [...ui.list.querySelectorAll(".row")].map((r) => r.dataset.id);

function startSelect() {
  state.sel = new Set();
  state.anchor = shownIds().includes(state.route.id) ? state.route.id : null;
  renderList();
}
function endSelect() {
  if (!state.sel) return;
  const inside = ui.selbar.contains(document.activeElement);
  state.sel = null;
  renderList();
  if (inside) ui.select.focus();
}
function choose(id, e) {
  if (!state.sel) startSelect();
  const ids = shownIds(), a = ids.indexOf(state.anchor), b = ids.indexOf(id);
  if (e.shiftKey && a >= 0) {
    for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) state.sel.add(x);
  } else {
    state.sel.has(id) ? state.sel.delete(id) : state.sel.add(id);
    state.anchor = id;
  }
  paintSelection();
}
function selectAll() {
  if (!state.sel) startSelect();
  for (const id of shownIds()) state.sel.add(id);
  paintSelection();
}

// Only the marks and the bar change; the rows are not built again.
function paintSelection() {
  ui.selbar.hidden = !state.sel;
  ui.nav.hidden = !!state.sel;
  ui.list.classList.toggle("selecting", !!state.sel);
  showNudge();
  if (!state.sel) return fill(ui.selbar);
  const ids = shownIds();
  for (const r of ui.list.querySelectorAll(".row")) r.setAttribute("aria-checked", String(state.sel.has(r.dataset.id)));
  if (!ui.selbar.querySelector(".selcount")) buildSelbar();
  const n = state.sel.size, hidden = n - ids.filter((id) => state.sel.has(id)).length;
  ui.selbar.querySelector(".selcount").textContent = n ? `${n} chosen${hidden ? `, ${hidden} not shown` : ""}` : "Press the ones you want";
  for (const b of ui.selbar.querySelectorAll("[data-need]")) b.disabled = !n;
}

function buildSelbar() {
  const chosen = () => state.items.filter((i) => state.sel.has(i.id));
  const bin = async () => {
    const ids = chosen().map((i) => i.id);
    try {
      await call("remove_many", { ids });
      endSelect();
      await reload(true);
      if (ids.includes(state.route.id)) await go({ page: "list" });
      ui.search.focus();
      toast(`${many(ids.length, "thing")} put in the bin.`, { seconds: 12, undo: async () => {
        try { await call("restore_many", { ids }); await reload(true); } catch (e) { oops(e); }
      } });
    } catch (e) { await reload(); oops(e); }
  };
  const setFree = async (free) => {
    const logins = chosen().filter((i) => i.kind === "login");
    if (!logins.length) return toast("This only works for logins.");
    try {
      await call("free_many", { ids: logins.map((i) => i.id), free });
      endSelect();
      await reload();
      if (state.route.page === "item") await go(state.route, true);
      ui.select.focus();
      toast(free ? `Helpers may sign in to ${many(logins.length, "login")} without asking.` : `Helpers ask each time for ${many(logins.length, "login")}.`);
    } catch (e) { await reload(); oops(e); }
  };
  // The question takes the place of the buttons; "No" brings them back.
  const swap = (text, yes, fn, from) => {
    const ask = confirmLine(text, yes, fn, () => { ask.replaceWith(actions); actions.children[from].focus(); }, "No");
    actions.replaceWith(ask);
  };
  const actions = h("div", { class: "selacts" },
    btn("Put in the bin", { class: "danger both", "data-need": "1", "data-bin": "1", onclick: () => {
      const n = chosen().length;
      if (n <= 20) return bin(); // a few come back with Undo; many are asked about first
      const kinds = Object.entries(KIND).map(([k, name]) => [chosen().filter((i) => i.kind === k).length, name.toLowerCase()]).filter(([k]) => k).map(([k, name]) => many(k, name));
      swap(`Put ${kinds.length > 1 ? kinds.slice(0, -1).join(", ") + " and " + kinds.at(-1) : kinds[0]} in the bin?`, "Yes, put them in the bin", bin, 0);
    } }, "trash"),
    h("p", { class: "small muted both" }, "When a helper needs these logins"),
    btn("Ask me each time", { "data-need": "1", onclick: () => setFree(false) }),
    btn("Sign in without asking", { "data-need": "1", onclick: () => {
      const n = chosen().filter((i) => i.kind === "login").length;
      if (!n) return toast("This only works for logins.");
      swap(`Let helpers you trust sign in to ${many(n, "login")} without asking?`, "Yes, without asking", () => setFree(true), 3);
    } }));
  fill(ui.selbar, h("div", { class: "line spread" }, h("p", { class: "selcount", role: "status" }), h("span", { class: "line" }, btn("Choose all", { class: "quiet small-btn", title: "Choose all (Ctrl+A)", onclick: selectAll }), btn("Done", { class: "quiet small-btn", title: "Stop choosing (Escape)", onclick: endSelect }))), actions);
}

async function go(route, force) {
  if (!ui) return;
  if (app.dirty && !force) return app.dirty(() => { app.dirty = null; go(route); });
  app.dirty = app.keys = null;
  hideAll();
  pageLeft();
  if (state.sel && route.page !== "list") endSelect();
  const mine = ++seq;
  const was = state.route;
  state.route = route;
  if (ui.pane.firstChild) left[was.page] = { at: ui.pane.scrollTop, on: ui.pane.contains(document.activeElement) && document.activeElement.textContent };
  const fromWas = state.from;
  // Back from a login goes to the check-up if that is where it was opened.
  if (["health", "cleanup", "activity"].includes(was.page) && route.page === "item") state.from = was.page;
  else if (was.page === "list" || route.page === "list") state.from = null;
  let node = null;
  if (was.page === "walk" && route.page !== "walk") await reload(); // the list was left alone while going through
  try {
    if (route.page === "item") node = await itemPage(route.id, app);
    else if (route.page === "edit") node = await editPage(route, app);
    else if (route.page !== "list") node = await pages[route.page](app);
  } catch (e) { oops(e); state.route = was; return; }
  if (mine !== seq || !ui) return;
  const section = { health: "health", cleanup: "health", walk: "health", activity: "activity", settings: "settings", import: "settings", chrome: "settings", bin: "settings", passphrase: "settings", recovery: "settings", links: "settings" }[route.page] || (state.from === "cleanup" ? "health" : state.from || "list");
  for (const b of ui.nav.children) b.setAttribute("aria-current", b.dataset.page === section ? "page" : "false");
  const fresh = was.page !== route.page || was.id !== route.id;
  if (!node) node = await restPage();
  if (mine !== seq || !ui) return;
  settle();
  // What is on screen now is remembered, so that it can move to where it belongs.
  const one = ui.shell.classList.contains("one"), header = [ui.side.querySelector(".bar"), ui.side.querySelector(".views")];
  const cards = snapshot(ui.list), oldBig = fresh && was.page === "item" && ui.pane.querySelector(".bigcard");
  const lid = one && ui.nav.offsetHeight ? { el: ghost(ui.nav), r: rectOf(ui.nav) } : null;
  const head = one && header[0].offsetHeight ? copyOf(header) : null;
  const walked = was.page === "walk" && route.page !== "walk" && !still() && paperOf(ui.pane);
  const from = oldBig && rectOf(oldBig).height ? { el: ghost(oldBig), r: rectOf(oldBig), size: getComputedStyle(oldBig.querySelector("h1")).fontSize, padding: getComputedStyle(oldBig).padding, paper: paperOf(ui.pane) } : null;
  const fan = fresh && route.page === "walk" && ui.pane.querySelector(".fan > :last-child"), start = fan && { r: rectOf(fan), paper: paperOf(ui.pane) };
  const paper = one && route.page === "list" && was.page !== "list" && !from && ui.pane.firstChild ? paperOf(ui.pane) : null;
  if (was.page === "list" && route.page !== "list") ui.top = ui.list.scrollTop;
  ui.shell.classList.toggle("open", route.page !== "list");
  ui.shell.classList.toggle("deep", ["item", "edit", "import", "chrome", "bin", "passphrase", "recovery", "links", "cleanup", "walk"].includes(route.page));
  ui.shell.classList.toggle("whole", route.page === "walk");
  const at = ui.pane.scrollTop;
  // Back on a page from one that was opened there: the same place, the same row.
  const again = fresh && left[route.page] && (PARENT[was.page] === route.page || (was.page === "item" && fromWas === route.page)) ? left[route.page] : null;
  fill(ui.pane, node);
  ui.pane.scrollTop = again ? again.at : fresh ? 0 : at;
  for (const r of ui.list.querySelectorAll(".row")) r.toggleAttribute("aria-current", r.dataset.id === route.id);
  showNudge();
  if (one && route.page === "list" && was.page !== "list") ui.list.scrollTop = ui.top || 0;
  const seen = !document.getElementById("over").firstChild;
  if (walked && seen) leave(walked);
  if (fresh && seen && ui.moved && !walked) { // the first page of all has the unlock's movement
    const big = route.page === "item" && node.querySelector(".bigcard");
    if (was.page + route.page === "itemedit" || was.page + route.page === "edititem") under(node); // the same card, other paper beneath it
    else if (big) {
      if (from && cards.some((c) => c.id === was.id)) slideBack({ from, list: ui.list, id: was.id }); // the one before goes home while the next comes
      cards.some((c) => c.id === route.id) ? drawOut({ cards, id: route.id, big, sheet: node, lid, head }) : rise(node);
    } else if (route.page === "list" && one) from ? slideBack({ from, list: ui.list, id: was.id, uncovered: true, pocket: ui.nav, head: header }) : takeOut({ list: ui.list, pocket: ui.nav, head: header, paper });
    else if (route.page === "list") from && slideBack({ from, list: ui.list, id: was.id });
    else if (one && was.page === "list") putAway({ cards, page: node, lid, head });
    else if (route.page === "walk") start && dealt(node, start);
    else rise(node);
  }
  ui.moved = true;
  if (!seen) return;
  const row = again?.on && [...node.querySelectorAll("button")].find((b) => b.textContent === again.on);
  if (row) row.focus({ preventScroll: true });
  else if (route.page !== "list") (node.querySelector("[autofocus]") || node.querySelector("h1"))?.focus({ preventScroll: true });
  else if (was.page !== "list" && was.id) (ui.list.querySelector(`[data-id="${CSS.escape(was.id || "")}"]`) || ui.search).focus({ preventScroll: true });
  else ui.search.focus({ preventScroll: true });
}

function leave(paper) {
  paper.classList.add("walked");
  lift(paper);
  run(paper, [{ transform: "none" }, { transform: `translateY(${innerHeight}px)` }], { duration: 280, easing: IN }, () => paper.remove());
}

// "Go through them": the small stack becomes the big one, the page sinks, bin and pocket come up.
function dealt(page, { r, paper }) {
  const pile = page.querySelector(".pile"), to = rectOf(pile), face = page.querySelector(".walk-face"), opts = { duration: 420, easing: OUT };
  if (still() || !face) return;
  paper.querySelector(".fan").style.visibility = "hidden"; // it is the big stack now
  ui.pane.before(paper);
  run(paper, [{ transform: "none" }, { transform: `translateY(${innerHeight}px)` }], { duration: 260, easing: IN }, () => paper.remove());
  pile.style.transformOrigin = "0 0";
  const hidden = Math.max(0, to.height - face.offsetHeight);
  run(pile, [{ transform: `translate(${r.left - to.left}px, ${r.top - to.top}px) scale(${r.width / to.width})`, clipPath: `inset(-20px -20px ${hidden}px -20px)` }, { transform: "none", clipPath: "inset(-20px -20px -20px -20px)" }], opts);
  for (const x of page.querySelectorAll(".slot")) run(x, [{ transform: `translateY(${innerHeight - rectOf(x).top + 20}px)` }, { transform: "none" }], opts);
  const top = page.querySelector(".walk-top");
  run(top, [{ transform: `translateY(${-rectOf(top).bottom}px)` }, { transform: "none" }], opts);
}

// The card stays where it lies; only what is beneath it comes.
function under(page) {
  const card = page.querySelector(".bigcard");
  for (const x of page.querySelectorAll("form > *, :scope > *")) if (card && !x.contains(card) && card.compareDocumentPosition(x) & 4 && !x.parentElement.closest(".sheet")) rise(x);
}

// Lifeless copies for a movement: the search and the filters as one piece, and the paper of an opened login without its card.
function copyOf(parts) {
  const a = rectOf(parts[0]), b = rectOf(parts[1]), r = { left: a.left, top: a.top, width: a.width, height: b.bottom - a.top, bottom: b.bottom };
  const el = h("div", { class: "ghost head-copy" }, parts.map((p) => p.cloneNode(true)));
  for (const x of el.querySelectorAll("[id]")) x.removeAttribute("id");
  Object.assign(el.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px" });
  return { el, r };
}
function paperOf(pane) {
  const el = ghost(pane);
  const big = el.querySelector(".bigcard");
  if (big) big.style.visibility = "hidden";
  if (!pane.querySelector(".page-top")?.offsetHeight) el.querySelector(".page-top")?.remove();
  el.classList.replace("pane", "paper-copy");
  const page = el.firstChild;
  if (page) page.style.marginTop = -pane.scrollTop + "px";
  return el;
}

// Beside the list, while nothing is open: what was used last and by whom, one press away.
async function restPage() {
  const last = state.items.filter((i) => i.used).sort(SORT.used).slice(0, 9);
  if (!last.length) return h("div", { class: "rest" }, h("p", null, "Pick something on the left, or just start typing."));
  let rows = [];
  try { rows = (await call("activity")).rows; } catch { /* the times are enough */ }
  return h("article", { class: "page lately" }, h("h1", null, "Used last"),
    h("div", { class: "table" }, last.slice(0, 8).map((it) => {
      const act = rows.find((x) => x.ok && x.name === it.name && Math.abs(x.t - it.used) < 120);
      return stock(h("button", { type: "button", class: "mini", onclick: () => go({ page: "item", id: it.id }) },
        h("strong", null, plain(it.name)),
        h("span", null, act ? `${act.who === "you" ? "You" : plain(act.who)} ${did(act)}` : plain(it.user || KIND[it.kind])),
        h("time", null, ago(it.used).replace(/^Today, /, ""))), it);
    })));
}

const PARENT = { import: "settings", chrome: "settings", bin: "settings", passphrase: "settings", recovery: "settings", links: "settings", cleanup: "health" };
document.addEventListener("keydown", (e) => {
  used();
  if (state.view !== "main" || !ui || document.getElementById("over").firstChild) return;
  if (app.keys) return app.keys(e);
  const t = e.target, typing = t.matches?.("input, textarea, select");
  const writing = t.matches?.("input:not([type=checkbox]):not([type=radio]), textarea") && !(t === ui.search && !t.value);
  if ((e.ctrlKey || e.metaKey) && e.key === "a" && !writing && ["list", "item"].includes(state.route.page) && ui.list.offsetParent) { e.preventDefault(); return selectAll(); }
  if (e.key === "Escape" && state.sel && !e.defaultPrevented) { e.preventDefault(); return endSelect(); }
  if (e.key === "Escape" && !e.defaultPrevented && state.route.page !== "list" && !typing) return go({ page: PARENT[state.route.page] || (state.route.page === "item" && state.from) || "list" });
  if (!typing && state.route.page !== "edit" && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) ui.search.focus(); // the letter lands in the search box
  if ((e.ctrlKey || e.metaKey) && e.key === "f") { e.preventDefault(); ui.search.focus(); }
});
document.addEventListener("click", () => used(), true);

start();
