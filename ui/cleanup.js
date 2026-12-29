// Clean up: many logins at once, or one at a time. Nothing here is gone for good: it goes to the bin.
import { call } from "./bridge.js";
import { h, fill, icon, iconBtn, btn, tile, oops, toast, hideAll, ago, later, plain, many } from "./dom.js";
import { back, secret } from "./item.js";
import { stock } from "./brands.js";
import * as fx from "./fx.js";

const open = new Set(); // sections that are folded open
const done = {}; // key → { text, ids }: what was just done, with its Undo
const keeps = new Map(); // group → the login chosen to stay
const unticked = new Set(); // "section id" the owner took the tick from
let siteNote = "";

const host = (it) => plain((it.sites?.[0] || "").replace(/^https:\/\//, "").replace(/\/$/, ""));
const whoLine = (it) => [plain(it.user || "No user name"), host(it)].filter(Boolean).join(" · ");
// The order "one by one" goes in, the same as the engine's next_one: never used first, then the longest ago.
const inTurn = (items) => items.filter((i) => i.kind === "login").sort((a, b) =>
  (a.used || 0) - (b.used || 0) || a.changed - b.changed || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

export async function cleanupPage(app) {
  if (app.state.route.from) { // entered anew, not on the way back from a login
    for (const k in done) delete done[k];
    siteNote = "";
    app.state.cleanupFrom = app.state.route.from;
  }
  let data, byId, working = false;
  const body = h("div", { class: "tidy-all" });

  async function load() {
    await app.reload();
    data = await call("cleanup");
    byId = new Map(app.state.items.map((i) => [i.id, i]));
  }
  // Draws again after a change, and puts the focus back where the work was.
  async function refresh(key) {
    await load();
    const pane = body.closest(".pane"), at = pane?.scrollTop;
    draw();
    if (pane) pane.scrollTop = at;
    (body.querySelector(`[data-key="${key}"] .undo`) || body.querySelector(`[data-key="${key}"] h2`) || body.querySelector("h2"))?.focus({ preventScroll: true });
  }
  // One action at a time.
  async function act(key, button, fn) {
    if (working) return;
    working = true;
    button.disabled = true;
    try { await fn(); } catch (e) { oops(e); }
    working = false;
    await refresh(key).catch(oops);
  }
  const toBin = (key, ids, button) => act(key, button, async () => {
    await call("remove_many", { ids });
    done[key] = { text: `${many(ids.length, "login")} put in the bin.`, ids };
  });
  // The copies slide under the one that stays, so one sees what "put together" does.
  function together(button) {
    if (fx.still()) return;
    const tiles = (button.closest(".bunch") || button.closest(".tidy")).querySelectorAll(".copies .tile");
    return Promise.all([...tiles].map((t) => t.animate([{ translate: getComputedStyle(t).translate }, { translate: "0px 0px" }],
      { duration: 280, easing: "cubic-bezier(.45, 0, .25, 1)", fill: "forwards" }).finished.catch(() => {})));
  }
  const merge = (key, groups, button) => act(key, button, async () => {
    await together(button);
    const out = [];
    try {
      for (const [n, g] of groups.entries()) {
        if (groups.length > 3) button.lastChild.textContent = `${n + 1} of ${groups.length}`;
        const keep = keeps.get(g.ids.join()) || g.keep;
        await call("merge", { ids: g.ids, keep });
        out.push(...g.ids.filter((id) => id !== keep));
      }
    } finally {
      if (out.length) done[key] = { text: `Done. ${many(out.length, "extra copy", "extra copies")} moved to the bin.`, ids: out };
    }
  });

  function section(key, title, count, why, { actions = [], inside, extra, show } = {}) {
    const was = done[key];
    if (!count && !was && !extra) return false;
    let box = null, look = null;
    if (count && inside) {
      box = h("div", { class: "tidy-body", hidden: !open.has(key) });
      if (open.has(key)) fill(box, inside());
      look = btn(open.has(key) ? "Close the list" : "Look first", { class: "quiet", "aria-expanded": String(open.has(key)), onclick: () => {
        const on = box.hidden;
        on ? open.add(key) : open.delete(key);
        box.hidden = !on;
        if (on && !box.childElementCount) fill(box, inside());
        look.setAttribute("aria-expanded", String(on));
        look.lastChild.textContent = on ? "Close the list" : "Look first";
      } });
    }
    return h("section", { class: "tidy", "data-key": key },
      h("h2", { tabindex: "-1" }, title, count > 0 && h("span", { class: "count" }, String(count))),
      count > 0 && why && h("p", { class: "muted small" }, why),
      count > 0 && show,
      was && h("p", { class: "done", role: "status" }, h("span", null, was.text), btn("Undo", { class: "undo", onclick: (e) => act(key, e.currentTarget, async () => {
        await call("restore_many", { ids: was.ids });
        delete done[key];
        toast("Back in your wallet.", { seconds: 3 });
      }) }, "undo")),
      extra,
      count > 0 && h("div", { class: "line" }, actions, look),
      box);
  }

  // Logins without a tick stay.
  function ticked(key, ids, title, why, extra) {
    ids = ids.filter((id) => byId.has(id));
    const chosen = () => ids.filter((id) => !unticked.has(key + " " + id));
    const go = btn("", { onclick: () => toBin(key, chosen(), go) }, "trash");
    const label = () => { const n = chosen().length; go.lastChild.textContent = n ? `Put ${n} in the bin` : "Nothing ticked"; go.disabled = !n; };
    label();
    return section(key, title, ids.length, why, { extra, actions: go, inside: () => h("ul", { class: "picks" }, ids.map((id) => {
      const it = byId.get(id);
      const box = h("input", { type: "checkbox", checked: !unticked.has(key + " " + id), onchange: () => { box.checked ? unticked.delete(key + " " + id) : unticked.add(key + " " + id); label(); } });
      return h("li", null, h("label", null, box, tile(it),
        h("span", { class: "who" }, h("span", { class: "name" }, plain(it.name)), h("span", { class: "sub" }, whoLine(it)))),
        iconBtn("next", "Open " + plain(it.name), { onclick: () => app.go({ page: "item", id }) }));
    })) });
  }

  // The copies of one login, lying on each other in the colour of the one that stays.
  function copies(g) {
    const top = byId.get(g.keep);
    return top && h("span", { class: "copies", "aria-hidden": "true" }, g.ids.slice(0, 3).map(() => stock(tile(top), top)));
  }

  function same() {
    const groups = data.same;
    const extra = groups.reduce((n, g) => n + g.ids.length - 1, 0);
    const go = btn("Put them together", { onclick: () => merge("same", groups, go) });
    const piles = h("div", { class: "piles", "aria-hidden": "true" }, groups.slice(0, 4).map(copies), groups.length > 4 && h("span", { class: "muted small" }, `and ${groups.length - 4} more`));
    return section("same", "The same login more than once", groups.length, extra === 1 ? "1 extra copy. One stays and gets everything, the other goes to the bin." : `${extra} extra copies. One stays and gets everything, the others go to the bin.`, { actions: go, show: piles, inside: () => groups.map((g) => {
      const one = btn("Put together", { onclick: () => merge("same", [g], one) });
      return h("div", { class: "bunch" },
        h("div", { class: "bunch-top" }, copies(g), h("span", { class: "who" }, h("span", { class: "name" }, plain(g.name)), h("span", { class: "sub" }, plain(g.user || "No user name"))), one),
        h("ul", null, g.ids.map((id) => {
          const it = byId.get(id);
          return it && h("li", null,
            h("button", { type: "button", class: "copy-line", onclick: () => app.go({ page: "item", id }) },
              h("span", { class: "who" }, h("span", { class: "name" }, host(it) || plain(it.name)), h("span", { class: "sub" }, "Changed " + later(ago(it.changed)))),
              id === g.keep && h("span", { class: "stays" }, "Stays")));
        })));
    }) });
  }

  function versions() {
    const groups = data.versions;
    const label = () => (groups.some((g) => (keeps.get(g.ids.join()) || g.keep) !== g.keep) ? "Keep the ones you chose" : "Keep the newest of each");
    const go = btn(label(), { onclick: () => merge("versions", groups, go) });
    return section("versions", "Same site and name, different passwords", groups.length, "One password stays. The others are kept with it as earlier passwords. Not sure which one works? Open the site and try.", { actions: go, inside: () => groups.map((g, n) => {
      const chosen = keeps.get(g.ids.join()) || g.keep;
      const one = btn("Keep this one", { onclick: () => merge("versions", [g], one) });
      return h("fieldset", { class: "bunch" },
        h("legend", { class: "sr" }, `Which password stays for ${plain(g.name)}`),
        h("div", { class: "bunch-top" }, h("span", { class: "who" }, h("span", { class: "name" }, plain(g.name)), h("span", { class: "sub" }, plain(g.user || "No user name"))), one),
        h("ul", null, g.ids.map((id) => {
          const it = byId.get(id);
          return it && h("li", null,
            h("label", null,
              h("input", { type: "radio", name: "keep" + n, checked: id === chosen, onchange: () => { keeps.set(g.ids.join(), id); go.lastChild.textContent = label(); } }),
              h("span", { class: "who" }, h("span", { class: "name" }, "Changed " + later(ago(it.changed))), h("span", { class: "sub" }, (id === g.keep ? "Newest. " : "") + (it.used ? "Used " + later(ago(it.used)) : "Never used")))),
            iconBtn("open", `Open the site and fill in this one, changed ${later(ago(it.changed))}`, { onclick: () => call("open_site", { id, fill: true }).then(() => toast("Opening in Chrome.", { seconds: 3 }), oops) }));
        })));
    }) });
  }

  function gone() {
    const look = btn(siteNote ? "Look again" : "Look which sites are gone", { class: siteNote ? "link" : "", onclick: () => act("gone", look, async () => {
      look.lastChild.textContent = "Looking. This can take a minute.";
      const r = await call("check_sites");
      const n = Array.isArray(r.gone) ? r.gone.length : r.gone;
      siteNote = `${many(r.checked, "site")} looked at. ${n ? n + " gone." : "All of them still exist."}`;
    }) });
    return ticked("gone", data.gone, "The site is gone", null,
      h("div", { class: siteNote ? "lookup again" : "lookup" }, h("p", { class: "muted small", role: "status" }, siteNote || "Only the names of your sites are looked up. Nothing else is sent."), look));
  }

  function draw() {
    const parts = [
      same(),
      versions(),
      ticked("no_user", data.no_user, "Without a user name", "Often half saved. Press “Look first” to keep some of them."),
      ticked("local", data.local, "Home network and test addresses", "Routers, test sites and the like. Press “Look first” to keep some of them."),
      gone(),
    ];
    const tidy = !data.same.length && !data.versions.length && !data.no_user.length && !data.local.length;
    const soFar = data.total > 0 && h("p", { class: "so-far" }, data.left === data.total ? `You have ${many(data.total, "login")}.` : data.left ? `You have ${many(data.total, "login")} and looked at ${data.total - data.left} of them.` : `You have looked at all ${data.total} of them.`);
    const waiting = inTurn(app.state.items).slice(data.total - data.left).slice(0, 3);
    fill(body,
      data.left > 0
        ? h("div", { class: "walk-start" },
          h("div", { class: "fan", "aria-hidden": "true" }, waiting.reverse().map((i) => stock(h("i", null, h("b", null, plain(i.name))), i))),
          soFar,
          btn("Go through them one by one", { class: "primary wide", id: "walk", onclick: () => app.go({ page: "walk" }) }),
          h("p", { class: "muted small" }, "Keep or bin, one at a time. Stop whenever you like."))
        : soFar || h("p", null, "There are no logins yet."),
      tidy && data.total > 0 && h("p", { class: "muted" }, "No doubles or half saved logins."),
      parts);
  }

  await load();
  draw();
  return h("article", { class: "page" },
    h("div", { class: "page-top" }, back(app, { page: app.state.cleanupFrom === "health" ? "health" : "list" })),
    h("h1", { tabindex: "-1" }, "Clean up"), body);
}

// One login at a time: a pile on the table, a pocket for what stays and a bin for the rest.
export async function walkPage(app) {
  fill(document.getElementById("toast")); // an older message would lie over the answers
  const past = []; // { it, stays }
  let now = null, busy = false;
  const leave = () => app.go({ page: "cleanup" });
  const count = h("p", { class: "walk-count" });
  const bar = h("i");
  const undo = btn("Undo", { class: "quiet", disabled: true, title: "Undo (Z)", "aria-keyshortcuts": "z", onclick: () => back1() }, "undo");
  const card = h("div", { class: "walk-card" });
  const under = h("div", { class: "pile-under", "aria-hidden": "true" });
  const beneath = h("div", { class: "beneath", "aria-hidden": "true" }); // the next one, seen when the top card is taken away
  const pile = h("div", { class: "pile" }, beneath, card, under);
  const said = h("p", { class: "walk-said", role: "status" });
  const answerBtn = (label, keep, key, cls, ic) => h("button", { type: "button", class: "answer " + cls, "aria-keyshortcuts": key,
    onkeydown: (e) => { if (e.repeat) e.preventDefault(); },
    // Keep can be pressed as fast as one likes; a double click never bins a card nobody has seen.
    onclick: (e) => { if (keep || e.detail < 2) judge(keep); } }, ic && icon(ic), h("span", null, label), h("kbd", { "aria-hidden": "true" }, key === "ArrowLeft" ? "←" : "→"));
  const bin = answerBtn("Bin", false, "ArrowLeft", "to-bin", "trash");
  const keep = answerBtn("Keep", true, "ArrowRight", "to-keep");
  // What was answered sticks out of where it went.
  const stood = { true: h("div", { class: "stood", "aria-hidden": "true" }), false: h("div", { class: "stood", "aria-hidden": "true" }) };
  const table = h("div", { class: "walk-table" }, pile, said,
    h("div", { class: "slot bin-slot" }, stood.false, bin), h("div", { class: "slot keep-slot" }, stood.true, keep));
  const root = h("article", { class: "walk" },
    h("header", { class: "walk-top" },
      btn("Stop", { class: "quiet", onclick: leave }, "back"), count, undo),
    h("div", { class: "walk-line", "aria-hidden": "true" }, bar),
    table);

  // What helps to decide, fetched once: who shares a password with whom.
  const names = new Map(app.state.items.map((i) => [i.id, i.name]));
  const turn = inTurn(app.state.items);
  const shares = new Map();
  try { for (const g of (await call("health")).reused) for (const id of g) shares.set(id, g.filter((x) => x !== id)); } catch { /* the flag alone is enough */ }

  function flags(it) {
    const out = [];
    const flag = (text, bad, ic = "warn") => out.push(h("li", { class: bad ? "bad" : "" }, icon(ic), h("span", null, text)));
    if (it.leaked) flag("Found in a leak", true);
    if (it.weak) flag("Easy to guess", true);
    if (it.reused) {
      const others = (shares.get(it.id) || []).map((id) => plain(names.get(id) || "")).filter(Boolean);
      flag(others.length ? `Same password as ${others.slice(0, 2).join(", ")}${others.length > 2 ? ` and ${others.length - 2} more` : ""}` : "Same password as another login", true);
    }
    const twins = app.state.items.filter((o) => o.id !== it.id && o.kind === "login" && o.user === it.user && o.sites?.[0] && o.sites[0].replace("//www.", "//") === it.sites?.[0]?.replace("//www.", "//")).length;
    if (twins) flag(`Saved ${twins + 1} times for this site`, true);
    if (it.passkeys) flag("Has a passkey", false, "passkey");
    if (it.code) flag("Has a code", false, "code");
    if (it.note) flag("Has a note", false, "note");
    if (it.fav) flag("A favourite", false, "star");
    return out;
  }

  // The cards still waiting show their edges under the top one, the next one first.
  function edges(it) {
    const judged = new Set(past.map((p) => p.it.id));
    const at = turn.findIndex((i) => i.id === it.id);
    const next = at < 0 ? [] : turn.slice(at + 1).filter((i) => !judged.has(i.id)).slice(0, Math.min(3, it.total - it.at));
    fill(under, next.map((i) => stock(h("i"), i)));
    const [n] = next, name = n && plain(n.name);
    fill(beneath, n && stock(h("header", { class: "walk-face" },
      h("p", { class: name.length > 34 ? "as-h1 long" : "as-h1" }, name), host(n) !== name && h("p", { class: "walk-site" }, host(n) || "No address")), n));
    beneath.hidden = !n;
  }
  // The last few answered, newest in front. `fresh`: the newest comes up once its card has arrived.
  function standing(fresh) {
    for (const stays of [true, false]) {
      const mine = past.filter((p) => p.stays === stays).slice(-3);
      fill(stood[stays], mine.map((p) => stock(h("i"), p.it)));
      if (fresh === stays && !fx.still()) stood[stays].lastChild.animate([{ translate: "0 16px" }, { translate: "0 0" }], { duration: 220, delay: 290, easing: fx.OUT, fill: "backwards" });
    }
  }

  // The way between the top of the pile and a mouth, for a lifeless copy that disappears into it.
  function way(stays, r) {
    const b = (stays ? keep : bin).getBoundingClientRect();
    const mouth = b.top + 7, s = Math.min(.46, (b.width - 20) / r.width);
    const dx = b.left + b.width / 2 - (r.left + r.width / 2), to = (top) => top - (r.top + r.height / 2) + (r.height * s) / 2;
    const tilt = stays ? 3 : -13;
    return { mouth, frames: [
      { transform: "none", offset: 0 },
      { transform: `translate(${dx * .8}px, ${Math.min(to(mouth - r.height * s - 14), to(mouth) * .55)}px) rotate(${tilt}deg) scale(${(1 + s) / 2.2})`, offset: .45 },
      { transform: `translate(${dx}px, ${to(mouth + 40)}px) rotate(${tilt * 1.4}deg) scale(${s})`, offset: 1 }] };
  }
  // Nothing shows below the mouth: that is what makes it go in.
  function flight(el, r, mouth, frames, duration, after) {
    const clip = h("div", { class: "fly-clip" }, fx.ghost(el, r));
    clip.style.clipPath = `inset(-100px -100px ${innerHeight - mouth}px -100px)`;
    fx.lift(clip);
    fx.run(clip.firstChild, frames, { duration, easing: "cubic-bezier(.45, .05, .4, 1)" }, () => { clip.remove(); after?.(); });
  }

  let rising = null, hid = null, landing = null;
  // Whatever the card on the table is still doing, it is done at once.
  function rest() { rising?.cancel(); rising = hid?.cancel() ?? null; landing?.(); }

  function give(stays) {
    const at = card.style.transform; // where the hand left it
    rest();
    hideAll(); // no shown password flies along in the copy
    card.style.transform = "";
    card.classList.remove("held");
    if (fx.still() || !card.firstChild) return;
    const r = card.getBoundingClientRect(), w = way(stays, r);
    if (at) w.frames[0].transform = at;
    flight(card, r, w.mouth, w.frames, stays ? 380 : 420);
    (stays ? keep : bin).animate([{ translate: "0 0" }, { translate: "0 4px" }, { translate: "0 0" }], { duration: 240, delay: 300, easing: fx.OUT });
  }
  function comeBack(stays, old) {
    if (fx.still()) return;
    const r = card.getBoundingClientRect(), w = way(stays, r);
    const frames = w.frames.map((f) => ({ ...f, offset: 1 - f.offset })).reverse();
    if (old) pile.append(old); // the card that was on top stays there until the returning one has landed
    const done = () => { if (landing !== done) return; landing = null; card.style.opacity = ""; old?.remove(); };
    landing = done;
    flight(card, r, w.mouth, frames, 400, done);
    card.style.opacity = "0"; // after the copy is made, or the copy is invisible too
  }

  function show(it) {
    const held = root.contains(document.activeElement) ? document.activeElement : null;
    hideAll();
    now = it;
    undo.disabled = !past.length;
    root.classList.toggle("over", !it);
    if (!it) return end();
    count.textContent = `${it.at} of ${it.total}`;
    bar.style.width = it.at > 1 ? `max(8px, ${(100 * (it.at - 1)) / it.total}%)` : "0";
    const marks = flags(it), name = plain(it.name), site = host(it);
    const openSite = () => call("open_site", { id: it.id, fill: true }).then(() => toast("Opening in Chrome.", { seconds: 3 }), oops);
    edges(it);
    standing();
    fill(card,
      stock(h("header", { class: "walk-face" },
        h("h1", { tabindex: "-1", class: name.length > 34 ? "long" : "" }, name),
        site !== name && h("p", { class: "walk-site" }, site || "No address"),
        it.sites?.length > 0 && iconBtn("open", "Open the site", { class: "face-open", onclick: openSite })), it),
      h("div", { class: "walk-paper" },
        h("dl", { class: "walk-facts" },
          h("dt", null, "User name"), h("dd", null, plain(it.user || "None")),
          h("dt", null, "Last used"), h("dd", null, ago(it.used)),
          h("dt", null, "Last changed"), h("dd", null, ago(it.changed))),
        marks.length > 0 && h("ul", { class: "flags" }, marks),
        it.password && h("div", { class: "group-box" }, secret(it.id, "password", "Password")),
        it.sites?.length > 0 && h("div", { class: "line" }, btn("Open the site", { class: "quiet", onclick: openSite }, "open"))));
    if (held && !held.isConnected) card.querySelector("h1").focus({ preventScroll: true });
  }

  // The end: the pocket with what stayed standing in it.
  function end() {
    count.textContent = "";
    bar.style.width = "100%";
    fill(under);
    beneath.hidden = true;
    const title = h("h1", { tabindex: "-1" }, "That was all of them"), kept = past.filter((p) => p.stays);
    const tally = past.length && kept.length === past.length ? `You kept all ${kept.length}.` : past.length ? `You kept ${kept.length} and binned ${past.length - kept.length}. The bin keeps them for 30 days.` : "The bin keeps what you put there for 30 days.";
    fill(card, h("div", { class: "walk-end" },
      h("div", { class: "end-pocket", "aria-hidden": "true" },
        h("div", { class: "end-cards" }, kept.slice(-4).map((p) => stock(h("i", null, h("b", null, plain(p.it.name))), p.it))),
        h("div", { class: "end-front" }, icon("sayplease"))),
      title, h("p", { class: "muted" }, tally),
      btn("Back to Clean up", { class: "primary", onclick: leave })));
    queueMicrotask(() => title.focus({ preventScroll: true }));
  }

  async function next() {
    const r = await call("next_one");
    show(r?.id ? r : null);
  }
  async function judge(stays) {
    if (busy || !now) return;
    busy = true;
    const it = now;
    try {
      await call("judge", { id: it.id, keep: stays });
      past.push({ it, stays });
      give(stays);
      said.textContent = `${plain(it.name)}: ${stays ? "kept" : "in the bin"}.`;
      await next();
      standing(stays);
      // the card that lay next lifts itself up
      if (now && !fx.still()) {
        rising = card.animate([{ transform: "translateY(14px) scale(.955)" }, { transform: "none" }], { duration: 340, easing: fx.SPRING });
        hid = beneath.animate([{ visibility: "hidden" }, { visibility: "hidden" }], { duration: 340 }); // or the card after it would peek over its top
      }
    } catch (e) { card.style.transform = ""; oops(e); }
    busy = false;
  }
  async function back1() {
    if (busy || !past.length) return;
    busy = true;
    const { it, stays } = past[past.length - 1];
    try {
      await call("judge", { id: it.id, keep: null }); // the answer is taken back, and out of the bin
      past.pop();
      said.textContent = `${plain(it.name)} is back. Keep or bin it.`;
      rest();
      fx.settle();
      hideAll();
      const old = now && !fx.still() ? card.cloneNode(true) : null;
      if (old) { old.classList.add("left-behind"); old.setAttribute("aria-hidden", "true"); old.inert = true; }
      show(it);
      comeBack(stays, old);
    } catch (e) { oops(e); }
    busy = false;
  }

  // The top card can also be taken by hand: right to keep, left to the bin.
  let drag = null;
  const aim = (dx) => {
    keep.classList.toggle("aimed", dx > 90);
    bin.classList.toggle("aimed", dx < -90);
    keep.classList.toggle("near", dx > 24);
    bin.classList.toggle("near", dx < -24);
  };
  card.addEventListener("pointerdown", (e) => {
    if (e.button || !now || busy || e.target.closest("button, input, a")) return;
    rest();
    drag = { x: e.clientX, y: e.clientY, dx: 0, id: e.pointerId };
    card.setPointerCapture(e.pointerId);
    card.classList.add("held");
    e.preventDefault();
  });
  card.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    drag.dx = e.clientX - drag.x;
    card.style.transform = `translate(${drag.dx}px, ${(e.clientY - drag.y) / 6}px) rotate(${drag.dx / 30}deg)`;
    aim(drag.dx);
  });
  const drop = (e) => {
    if (drag?.id !== e.pointerId) return;
    const { dx } = drag;
    drag = null;
    aim(0);
    if (e.type === "pointerup" && Math.abs(dx) > 90) return judge(dx > 0);
    const was = card.style.transform;
    card.style.transform = "";
    card.classList.remove("held");
    if (was && !fx.still()) rising = card.animate([{ transform: was }, { transform: "none" }], { duration: 420, easing: fx.SPRING });
  };
  card.addEventListener("pointerup", drop);
  card.addEventListener("pointercancel", drop);

  await next();
  app.keys = (e) => {
    if (!root.isConnected) { app.keys = null; return; }
    if (e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === "escape") { e.preventDefault(); return leave(); }
    if (k === "z") { e.preventDefault(); return back1(); }
    if (e.ctrlKey || e.shiftKey || (k !== "arrowleft" && k !== "arrowright")) return;
    e.preventDefault();
    if (!e.repeat) judge(k === "arrowright");
  };
  return root;
}
