// One thing in the wallet: looking at it.
import { call } from "./bridge.js";
import { stock } from "./brands.js";
import { h, fill, icon, iconBtn, btn, toggle, copy, copyOpen, ticked, oops, toast, onHide, ago, later, short, plain } from "./dom.js";

const DOTS = "••••••••••••";

export const back = (app, to = { page: "list" }, label = "Back") => btn(label, { class: "quiet back", onclick: () => app.go(to) }, "back");

function field(label, value, actions, extra, cls = "") {
  return h("div", { class: "field " + cls }, h("div", { class: "field-text" }, h("span", { class: "label" }, label), value), h("div", { class: "acts" }, actions), extra);
}
// The copy button answers where it was pressed: for a moment it is a tick.
function copyBtn(id, key, label, name = label.toLowerCase()) {
  const b = iconBtn("copy", `Copy ${name}`, { onclick: async () => {
    if (await copy(id, key, label)) ticked(b);
  } });
  return b;
}
// Plain words that are no secret, with their own copy button.
function openField(label, text) {
  const value = h("span", { class: "value" }, text);
  return field(label, value, copyOpen(value, text, `Copy ${label.toLowerCase()}`));
}

// A value that stays hidden until asked for, and hides again after 20 seconds.
export function secret(id, key, label, { block = false, dots = DOTS, cls = "", name = label.toLowerCase() } = {}) {
  const value = h("span", { class: block ? "value note hidden" : "value mono hidden" }, dots);
  let timer = 0, off = null, turn = 0;
  const show = iconBtn("eye", `Show ${name}`, { "aria-pressed": "false", onclick: async () => {
    if (timer) return hide();
    const mine = ++turn;
    try {
      const r = await call("reveal", { id, field: key });
      if (mine !== turn || !value.isConnected) return;
      value.textContent = r.value;
      value.classList.remove("hidden");
      set(true);
      timer = setTimeout(hide, 20000);
      off = onHide(hide);
    } catch (e) { oops(e); }
  } });
  function set(on) {
    const say = `${on ? "Hide" : "Show"} ${name}`;
    show.setAttribute("aria-pressed", String(on));
    show.setAttribute("aria-label", say); show.title = say;
    fill(show, icon(on ? "eyeoff" : "eye"), on && ringOf().ring); // the ring runs out: then it is hidden again
  }
  function hide() {
    turn++;
    clearTimeout(timer); timer = 0; off?.();
    value.textContent = dots; value.classList.add("hidden");
    set(false);
  }
  return field(label, value, [show, copyBtn(id, key, label, name)], null, cls);
}

// Time that runs out, drawn as a ring.
function ringOf() {
  const ns = "http://www.w3.org/2000/svg", ring = document.createElementNS(ns, "svg");
  ring.setAttribute("viewBox", "0 0 36 36"); ring.setAttribute("class", "ring"); ring.setAttribute("aria-hidden", "true");
  const circle = (cls) => { const c = document.createElementNS(ns, "circle"); for (const [k, v] of Object.entries({ cx: 18, cy: 18, r: 15, class: cls })) c.setAttribute(k, v); ring.append(c); return c; };
  circle("track");
  return { ring, arc: circle("arc") };
}
function codeField(id) {
  const { ring, arc } = ringOf();
  const left = h("span", { class: "left" });
  const clockBox = h("span", { class: "clock off", title: "Seconds left" }, ring, left);
  const value = h("span", { class: "value mono code hidden" }, "••• •••");
  let timer = 0, off = null, turn = 0, until = 0;
  const show = iconBtn("eye", "Show code", { "aria-pressed": "false", onclick: () => {
    if (timer) return hide();
    until = Date.now() + 60000;
    off = onHide(hide);
    timer = setInterval(step, 1000);
    set(true);
    step();
  } });
  async function step() {
    if (!value.isConnected || Date.now() > until) return hide();
    const mine = turn;
    try {
      const r = await call("code", { id });
      if (mine !== turn) return;
      value.textContent = r.code.replace(/^(\d{3,4})(\d{3,4})$/, "$1 $2");
      value.classList.remove("hidden");
      clockBox.classList.remove("off");
      left.textContent = r.left;
      arc.style.strokeDashoffset = String(94.25 * (1 - r.left / r.period));
    } catch (e) { hide(); oops(e); }
  }
  function set(on) {
    const name = on ? "Hide code" : "Show code";
    show.setAttribute("aria-pressed", String(on));
    show.setAttribute("aria-label", name); show.title = name;
    fill(show, icon(on ? "eyeoff" : "eye"));
  }
  function hide() {
    turn++; clearInterval(timer); timer = 0; off?.();
    value.textContent = "••• •••"; value.classList.add("hidden"); clockBox.classList.add("off");
    left.textContent = "";
    set(false);
  }
  return field("Code", value, [clockBox, show, copyBtn(id, "code", "Code")], null, "main");
}

export async function itemPage(id, app) {
  const it = await call("get", { id });
  const login = it.kind === "login";
  const site = it.sites?.[0] ? plain(it.sites[0].replace(/^https:\/\//, "").replace(/\/$/, "")) : "";
  const chrome = (name, args) => async () => {
    try { await call(name, args); toast("Opening in Chrome.", { seconds: 3 }); } catch (e) { oops(e); }
  };
  const problems = [it.leaked && "It was found in a leak.", it.weak && "It is easy to guess.", it.reused && "It is used somewhere else too."].filter(Boolean);
  const change = login && it.sites?.length > 0 && btn(problems.length ? "Change it on the site" : "Change the password on the site", { class: problems.length ? "small-btn" : "quiet small-btn", onclick: chrome("change_password", { id }) }, problems.length ? null : "open");
  const fields = [];
  if (it.kind === "key") fields.push(secret(id, "secret", "Key", { cls: "main" }));
  if (it.user && it.kind !== "card") fields.push(field(it.kind === "key" ? "Used by" : "User name", h("span", { class: "value" }, plain(it.user).split(/(?=[@.])|(?<=\+)/).map((p, i) => [i > 0 && h("wbr"), p])), copyBtn(id, "user", "User name"), null, "main"));
  if (login && it.password) fields.push(secret(id, "password", "Password", { cls: "main" }));
  if (problems.length) fields.push(h("div", { class: "problem" }, icon("warn"), h("p", null, problems.join(" ")), change));
  if (it.code) fields.push(codeField(id));
  if (it.note) fields.push(secret(id, "note", it.kind === "note" ? "Text" : "Note", { block: true, dots: "Hidden. Press the eye to read it.", cls: it.kind === "note" ? "main" : "" }));
  const card = it.kind === "card" && h("div", { class: "card-numbers" },
    secret(id, "number", "Card number", { dots: "•••• •••• •••• " + plain(it.last4 || "••••"), cls: "number" }),
    h("div", { class: "card-row" }, it.holder && openField("Name on card", plain(it.holder)), it.exp && openField("Good until", plain(it.exp)), secret(id, "cvv", "Security number", { dots: "•••" })));

  const passkeys = it.passkey_list?.length > 0 && h("section", null, h("h2", null, "Passkeys"),
    h("div", { class: "group-box" }, it.passkey_list.map((p) => {
      const bin = iconBtn("trash", `Remove the passkey for ${plain(p.site)}`, { onclick: () => {
        const ask = confirmLine("Remove this passkey? You can't sign in with it any more. This cannot be undone.", "Remove passkey", async () => {
          try { await call("remove_passkey", { id, passkey: p.id }); toast("Passkey removed."); await app.reload(); app.go({ page: "item", id }, true); }
          catch (e) { oops(e); }
        }, () => { ask.remove(); bin.focus(); });
        if (!line.querySelector(".confirm")) line.append(ask);
      } });
      const line = field(plain(p.site), h("span", { class: "value" }, plain(p.user)), bin, h("small", { class: "under" }, `Made ${later(ago(p.made))}. ${p.used ? "Last used " + later(ago(p.used)) + "." : "Not used yet."}`));
      return line;
    })));

  // The address stands under the name already; here only when there is more to say.
  const sites = (it.sites?.length > 1 || it.subdomains) && field(it.sites.length > 1 ? "Addresses" : "Address",
    h("ul", { class: "sites" }, it.sites.map((s) => h("li", null, plain(s.replace(/^https:\/\//, ""))))), null,
    it.subdomains && h("small", { class: "under" }, it.sites.length > 1 ? "Also works on addresses under these." : "Also works on addresses under it."));

  const remove = async () => {
    try {
      await call("remove", { id });
      await app.reload();
      await app.go({ page: "list" }, true);
      toast(`${short(plain(it.name))} is in the bin.`, { seconds: 12, undo: async () => {
        try { await call("restore", { id }); await app.reload(); app.go({ page: "item", id }); } catch (e) { oops(e); }
      } });
    } catch (e) { oops(e); }
  };

  const keep = (part) => async (on, input) => {
    try { await call("save", { id, kind: it.kind, ...part(on) }); await app.reload(); return true; }
    catch (e) { input.checked = !on; oops(e); return false; }
  };
  const free = login && it.sites?.length > 0 && toggle("Helpers may sign in here without asking", !!it.free, keep((on) => ({ free: on })), "Only helpers you chose “Always” for. You see a message each time.");
  if (free && !it.helpers) free.querySelector("input").disabled = true;
  const may = it.kind !== "card" && toggle(`Helpers may ask for this ${it.kind}`, it.helpers, async (on, input) => {
    if (await keep((v) => ({ helpers: v }))(on, input) && free) {
      const box = free.querySelector("input");
      box.disabled = !on;
      if (!on) box.checked = false; // the wallet takes "without asking" back too
    }
  }, free ? undefined : "You are asked each time.");
  // A login that belongs to no site can't be filled in by anybody: say that instead of offering switches that do nothing.
  const homeless = login && !it.sites?.length;

  const star = iconBtn("star", "Favourite", { class: it.fav ? "on" : "", "aria-pressed": String(!!it.fav), onclick: async () => {
    try {
      await call("save", { id, kind: it.kind, fav: !it.fav });
      it.fav = !it.fav; star.classList.toggle("on", it.fav); star.setAttribute("aria-pressed", String(it.fav));
      await app.reload();
    } catch (err) { oops(err); }
  } });
  const under = it.kind === "card" ? [it.brand && plain(it.brand)[0].toUpperCase() + plain(it.brand).slice(1), it.last4 && "ends in " + plain(it.last4)].filter(Boolean).join(", ") : site;
  const open = login && it.sites?.length > 0 && btn("Open and fill in", { class: "primary wide", onclick: chrome("open_site", { id, fill: true }) }, "open");
  const from = { health: "Check-up", cleanup: "Clean up", activity: "Activity" }[app.state.from];
  return h("article", { class: from ? "page item from" : "page item" },
    h("div", { class: "page-top" }, back(app, { page: app.state.from || "list" }, from)),
    stock(h("header", { class: "bigcard" + (card ? " bank" : "") },
      h("div", { class: "card-words" }, h("h1", { tabindex: "-1", class: it.name.length > 26 ? "long" : null }, plain(it.name)), !card && under && h("p", { class: "card-more" }, under)),
      h("div", { class: "card-tools" }, star, iconBtn("edit", "Edit", { onclick: () => app.go({ page: "edit", id, kind: it.kind }) }), iconBtn("trash", "Remove", { onclick: remove })),
      card), it),
    open,
    (fields.length > 0 || sites) && h("div", { class: "group-box" }, fields, sites),
    passkeys,
    homeless
      ? h("section", { class: "ask-line" }, h("p", { class: "muted" }, "Without an address, helpers and Chrome cannot fill this in."), btn("Add an address", { class: "small-btn", onclick: () => app.go({ page: "edit", id, kind: it.kind }) }))
      : may && h("section", { class: "allow-helpers" }, h("h2", null, "Helpers"), may, free),
    h("section", { class: "times" },
      h("p", { class: "muted" }, it.used ? `Last used ${later(ago(it.used))}. ` : "Not used yet. ", it.changed && `Changed ${later(ago(it.changed))}.`),
      it.history > 0 && earlier(id, it.history),
      !problems.length && it.password && change));
}

// Passwords this login had before: closed until asked for, each one hidden like the one it has now.
function earlier(id, n) {
  const box = h("div", { class: "group-box", hidden: true });
  const open = h("button", { type: "button", class: "fold", "aria-expanded": "false", onclick: async () => {
    try {
      if (!box.childElementCount) fill(box, (await call("earlier", { id })).times.map((t, i) => secret(id, "earlier:" + i, "Until " + later(ago(t)), { name: "the password used until " + later(ago(t)) })));
      box.hidden = !box.hidden;
      open.setAttribute("aria-expanded", String(!box.hidden));
    } catch (e) { oops(e); }
  } }, icon("next"), h("span", null, n === 1 ? "1 earlier password" : `${n} earlier passwords`));
  return h("div", null, open, box);
}

// A question in the page itself. Escape means no.
export function confirmLine(text, yes, onyes, onno, stay = "Keep it") {
  const no = btn(stay, { class: "outline", onclick: onno });
  const box = h("div", { class: "confirm", role: "alertdialog", "aria-label": text, onkeydown: (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onno(); } } },
    h("p", null, text), h("div", { class: "line" }, no, btn(yes, { class: "danger", onclick: onyes })));
  queueMicrotask(() => no.focus());
  return box;
}
