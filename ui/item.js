// One thing in the wallet: looking at it, and adding or changing it.
import { call } from "./bridge.js";
import { h, fill, icon, iconBtn, btn, toggle, tile, copy, oops, toast, onHide, ago, later, short, plain, many } from "./dom.js";
import { meter } from "./entry.js";

const STRENGTH = ["Very easy to guess", "Easy to guess", "Okay", "Strong", "Very strong"];
const DOTS = "••••••••••••";

export const back = (app, to = { page: "list" }) => btn("Back", { class: "quiet back", onclick: () => app.go(to) }, "back");

function field(label, value, actions, extra) {
  return h("div", { class: "field" }, h("div", { class: "field-text" }, h("span", { class: "label" }, label), value), h("div", { class: "acts" }, actions), extra);
}

// A value that stays hidden until asked for, and hides again after 20 seconds.
function secret(id, key, label, { block = false, dots = DOTS } = {}) {
  const value = h("span", { class: block ? "value note hidden" : "value mono hidden" }, dots);
  const bar = h("i", { class: "drain" });
  let timer = 0, off = null, turn = 0;
  const show = iconBtn("eye", `Show ${label.toLowerCase()}`, { "aria-pressed": "false", onclick: async () => {
    if (timer) return hide();
    const mine = ++turn;
    try {
      const r = await call("reveal", { id, field: key });
      if (mine !== turn || !value.isConnected) return;
      value.textContent = r.value;
      value.classList.remove("hidden");
      set(true);
      bar.classList.remove("run"); void bar.offsetWidth; bar.classList.add("run");
      timer = setTimeout(hide, 20000);
      off = onHide(hide);
    } catch (e) { oops(e); }
  } });
  function set(on) {
    const name = `${on ? "Hide" : "Show"} ${label.toLowerCase()}`;
    show.setAttribute("aria-pressed", String(on));
    show.setAttribute("aria-label", name); show.title = name;
    fill(show, icon(on ? "eyeoff" : "eye"));
  }
  function hide() {
    turn++;
    clearTimeout(timer); timer = 0; off?.();
    value.textContent = dots; value.classList.add("hidden");
    bar.classList.remove("run");
    set(false);
  }
  return field(label, value, [show, iconBtn("copy", `Copy ${label.toLowerCase()}`, { onclick: () => copy(id, key, label) })], bar);
}

function codeField(id) {
  const ns = "http://www.w3.org/2000/svg";
  const ring = document.createElementNS(ns, "svg");
  ring.setAttribute("viewBox", "0 0 36 36"); ring.setAttribute("class", "ring"); ring.setAttribute("aria-hidden", "true");
  const circle = (cls) => { const c = document.createElementNS(ns, "circle"); for (const [k, v] of Object.entries({ cx: 18, cy: 18, r: 15, class: cls })) c.setAttribute(k, v); ring.append(c); return c; };
  circle("track"); const arc = circle("arc");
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
  return field("Code", value, [clockBox, show, iconBtn("copy", "Copy code", { onclick: () => copy(id, "code", "Code") })]);
}

export async function itemPage(id, app) {
  const it = await call("get", { id });
  const login = it.kind === "login";
  const problems = [it.weak && "This password is easy to guess.", it.reused && "This password is also used somewhere else."].filter(Boolean);
  const fields = [];
  if (it.user) fields.push(field("User name", h("span", { class: "value" }, plain(it.user).split(/(?=@)/).map((p) => [h("wbr"), p])), [iconBtn("copy", "Copy user name", { onclick: () => copy(id, "user", "User name") })]));
  if (it.kind === "card") {
    if (it.holder) fields.push(field("Name on card", h("span", { class: "value" }, plain(it.holder)), []));
    fields.push(secret(id, "number", "Card number", { dots: "•••• •••• •••• " + plain(it.last4 || "••••") }));
    if (it.exp) fields.push(field("Good until", h("span", { class: "value" }, plain(it.exp)), []));
    fields.push(secret(id, "cvv", "Security number", { dots: "•••" }));
  }
  if (login && it.password) fields.push(secret(id, "password", "Password"));
  if (it.kind === "key") fields.push(secret(id, "secret", "Key"));
  if (it.code) fields.push(codeField(id));
  if (it.note) fields.push(secret(id, "note", "Note", { block: true, dots: "Hidden. Press the eye to read it." }));

  const passkeys = it.passkey_list?.length > 0 && h("section", null, h("h2", null, "Passkeys"),
    h("div", { class: "group-box" }, it.passkey_list.map((p) => {
      const line = field(plain(p.site), h("span", { class: "value" }, plain(p.user)), [iconBtn("trash", `Remove the passkey for ${plain(p.site)}`, { onclick: () => {
        const ask = confirmLine("Remove this passkey? You can't sign in with it any more. This cannot be undone.", "Remove passkey", async () => {
          try { await call("remove_passkey", { id, passkey: p.id }); toast("Passkey removed."); await app.reload(); app.go({ page: "item", id }, true); }
          catch (e) { oops(e); }
        }, () => ask.replaceWith(line));
        line.replaceWith(ask);
      } })], h("small", { class: "under" }, `Made ${later(ago(p.made))}. ${p.used ? "Last used " + later(ago(p.used)) + "." : "Not used yet."}`));
      return line;
    })));

  const sites = it.sites?.length > 0 && h("section", null, h("h2", null, it.sites.length > 1 ? "Addresses" : "Address"),
    h("ul", { class: "sites" }, it.sites.map((s) => h("li", null, plain(s)))),
    it.subdomains && h("p", { class: "muted small" }, "Also works on addresses under these."));

  const remove = async () => {
    try {
      await call("remove", { id });
      await app.reload();
      await app.go({ page: "list" }, true);
      toast(`${short(plain(it.name))} is in the bin.`, { seconds: 9, undo: async () => {
        try { await call("restore", { id }); await app.reload(); app.go({ page: "item", id }); } catch (e) { oops(e); }
      } });
    } catch (e) { oops(e); }
  };

  return h("article", { class: "page" },
    back(app, { page: app.state.from || "list" }),
    h("header", { class: "title" }, tile(it, true),
      h("div", null, h("h1", { tabindex: "-1" }, plain(it.name)), h("p", { class: "muted" }, it.sites?.[0] ? plain(it.sites[0].replace(/^https:\/\//, "")) : "A " + it.kind)),
      iconBtn("star", "Favourite", { class: it.fav ? "on" : "", "aria-pressed": String(!!it.fav), onclick: async (e) => {
        const b = e.currentTarget;
        try {
          await call("save", { id, kind: it.kind, fav: !it.fav });
          it.fav = !it.fav; b.classList.toggle("on", it.fav); b.setAttribute("aria-pressed", String(it.fav));
          await app.reload();
        } catch (err) { oops(err); }
      } })),
    problems.length > 0 && h("p", { class: "problem" }, icon("warn"), h("span", null, problems.join(" "))),
    fields.length > 0 && h("div", { class: "group-box" }, fields),
    passkeys,
    sites,
    it.kind !== "card" && h("section", { class: "allow-helpers" }, toggle(`Helpers may ask for this ${it.kind}`, it.helpers, async (on, input) => {
      try { await call("save", { id, kind: it.kind, helpers: on }); await app.reload(); }
      catch (e) { input.checked = !on; oops(e); }
    }, "You still say yes each time.")),
    h("dl", { class: "facts" },
      h("dt", null, "Last used"), h("dd", null, ago(it.used)),
      h("dt", null, "Last changed"), h("dd", null, ago(it.changed)),
      ),
    it.history > 0 && earlier(id, it.history),
    h("div", { class: "line spread" }, btn("Edit", { onclick: () => app.go({ page: "edit", id, kind: it.kind }) }, "edit"), btn("Remove", { class: "quiet danger", onclick: remove }, "trash")));
}

// Passwords this login had before: closed until asked for, each one hidden like the one it has now.
function earlier(id, n) {
  const box = h("div", { class: "group-box", hidden: true });
  const open = btn(`Earlier passwords (${n})`, { class: "quiet", "aria-expanded": "false", onclick: async () => {
    try {
      if (!box.childElementCount) fill(box, (await call("earlier", { id })).times.map((t, i) => secret(id, "earlier:" + i, "Until " + ago(t))));
      box.hidden = !box.hidden;
      open.setAttribute("aria-expanded", String(!box.hidden));
    } catch (e) { oops(e); }
  } });
  return h("section", null, open, box);
}

export function confirmLine(text, yes, onyes, onno) {
  const no = btn("Keep it", { onclick: onno });
  const box = h("div", { class: "confirm", role: "alertdialog", "aria-label": text }, h("p", null, text), h("div", { class: "line" }, no, btn(yes, { class: "danger", onclick: onyes })));
  queueMicrotask(() => no.focus());
  return box;
}

function generator(use, closed) {
  const opt = { length: 20, words: false, symbols: true, digits: true };
  let made = "", turn = 0;
  const out = h("output", { class: "mono made" });
  const m = meter();
  const range = h("input", { type: "range", id: "len", min: "8", max: "64", value: "20", oninput: () => { opt.length = +range.value; make(); } });
  const len = h("label", { for: "len" });
  const symbols = toggle("Symbols", true, (on) => { opt.symbols = on; make(); });
  const digits = toggle("Digits", true, (on) => { opt.digits = on; make(); });
  const words = toggle("Use words", false, (on) => {
    opt.words = on;
    range.min = on ? "3" : "8"; range.max = on ? "10" : "64";
    opt.length = on ? 5 : 20; range.value = String(opt.length);
    symbols.hidden = digits.hidden = on;
    make();
  });
  async function make() {
    const mine = ++turn;
    len.textContent = opt.words ? many(opt.length, "word") : many(opt.length, "character");
    try {
      const r = await call("generate", { ...opt });
      if (mine !== turn) return;
      made = r.value; out.textContent = made; m.set(r.strength, STRENGTH[r.strength]);
    } catch (e) { oops(e); }
  }
  const el = h("div", { class: "generator enter" }, out, m, len, range, words, symbols, digits,
    h("div", { class: "line end" }, btn("Another one", { onclick: make }, "dice"), btn("Use this", { class: "primary", onclick: () => { use(made); close(); } })));
  const off = onHide(close);
  function close() { turn++; made = ""; out.textContent = ""; el.remove(); off(); closed(); }
  el.close = close;
  make();
  return el;
}

export async function editPage({ id, kind }, app) {
  const it = id ? await call("get", { id }) : { kind, sites: [], helpers: kind === "login" };
  kind = it.kind;
  const changed = {}; // only what was touched is sent; the rest stays as it was
  let oddOk = false;
  const mark = () => { app.dirty = leave; };
  const set = (k, v) => { changed[k] = v; mark(); };
  let n = 0;
  const control = (label, el, hint) => {
    el.id = el.id || "f" + ++n;
    return h("div", { class: "control" }, h("label", { for: el.id }, label), el, hint && h("small", null, hint));
  };
  // For secrets: an empty box means "leave it as it is".
  const input = (k, props = {}, keep = false) => h("input", { type: "text", autocomplete: "off", spellcheck: "false", ...props, oninput: (e) => {
    const v = e.target.value;
    if (keep && !v) delete changed[k]; else changed[k] = v;
    mark();
  } });
  const saved = (has) => (has ? "Saved. Type to replace it" : "");

  const name = input("name", { value: it.name || "", required: true, autofocus: !id });
  const parts = [control("Name", name)];
  let sitesBox = null;

  const passwordBlock = () => {
    const pw = input("password", { id: "pw", type: "password", class: "mono", placeholder: saved(it.password) }, true);
    let off = null;
    const see = (on) => { pw.type = on ? "text" : "password"; fill(eye, icon(on ? "eyeoff" : "eye")); off?.(); off = on ? onHide(() => see(false)) : null; };
    const eye = iconBtn("eye", "Show what you typed", { onclick: () => see(pw.type === "password") });
    const holder = h("div");
    let gen = null;
    const open = btn("Make a password", { class: "quiet", "aria-expanded": "false", onclick: () => {
      if (gen) return gen.close();
      gen = generator((v) => { pw.value = v; set("password", v); }, () => { gen = null; open.setAttribute("aria-expanded", "false"); });
      open.setAttribute("aria-expanded", "true");
      holder.append(gen);
    } }, "dice");
    return h("div", { class: "control" }, h("label", { for: "pw" }, "Password"), h("div", { class: "with" }, pw, eye), open, holder);
  };

  if (kind === "login") parts.push(control("User name", input("user", { value: it.user || "" })), passwordBlock());
  if (kind === "key") {
    parts.push(control("Used by", input("user", { value: it.user || "" }), "An account or project name, if you like."));
    parts.push(control("Key", input("secret", { type: "password", class: "mono", placeholder: saved(!!id) }, true)));
  }
  if (kind === "card") {
    parts.push(control("Name on card", input("holder", { value: it.holder || "" })));
    parts.push(control("Card number", input("number", { class: "mono", inputmode: "numeric", placeholder: it.last4 ? "Saved, ends in " + it.last4 : "" }, true)));
    parts.push(h("div", { class: "two" },
      control("Good until", input("exp", { value: it.exp || "", placeholder: "MM/YY" })),
      control("Security number", input("cvv", { type: "password", class: "mono", inputmode: "numeric", placeholder: id ? "Saved" : "" }, true))));
  }
  const siteError = h("p", { class: "error", role: "alert" });
  if (kind === "login" || kind === "key") {
    sitesBox = h("textarea", { rows: "2", spellcheck: "false", class: "mono", placeholder: "https://example.com", oninput: () => {
      set("sites", sitesBox.value);
      siteError.textContent = ""; sitesBox.removeAttribute("aria-invalid");
      oddOk = false; save.lastChild.textContent = "Save";
    } });
    sitesBox.value = (it.sites || []).join("\n");
    parts.push(control("Addresses", sitesBox, "One on each line. It only works on exactly these."), siteError,
      toggle("Also on addresses under these", !!it.subdomains, (on) => set("subdomains", on), "For example login.example.com under example.com."));
  }
  if (kind === "login") {
    const code = input("code", { class: "mono", placeholder: saved(it.code) }, true);
    parts.push(control("Code setup key", code, "The site shows it when you turn on codes. A link starting with otpauth:// works too."));
    if (it.code) parts.push(toggle("Remove the saved code", false, (on) => { if (on) { changed.code = ""; code.value = ""; } else delete changed.code; code.disabled = on; mark(); }));
  }

  const note = h("textarea", { rows: kind === "note" ? "10" : "3", oninput: () => set("note", note.value) });
  const noteControl = control(kind === "note" ? "Text" : "Note", note);
  if (it.note) {
    note.hidden = true;
    const open = btn("Show the note to change it", { onclick: async () => {
      try {
        const r = await call("reveal", { id, field: "note" });
        note.value = r.value; note.hidden = false; open.remove(); note.focus();
        onHide(() => {
          if ("note" in changed) return; // half-written text is not thrown away
          note.value = ""; note.hidden = true; noteControl.append(open);
        });
      } catch (e) { oops(e); }
    } }, "eye");
    noteControl.append(open);
  }
  parts.push(noteControl);
  if (kind !== "card") parts.push(toggle("Helpers may ask for this " + kind, !!it.helpers, (on) => set("helpers", on), "You still say yes each time."));
  parts.push(toggle("Favourite", !!it.fav, (on) => set("fav", on)));

  const error = h("p", { class: "error", role: "alert" });
  const save = btn("Save", { type: "submit", class: "primary" });
  const goBack = () => app.go(id ? { page: "item", id } : { page: "list" });
  const buttons = h("div", { class: "line end" }, btn("Cancel", { onclick: goBack }), save);
  const actions = h("div", { class: "actions" }, error, buttons);
  const form = h("form", { class: "edit", novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = siteError.textContent = "";
    if (!name.value.trim()) { error.textContent = "Give it a name first."; return name.focus(); }
    save.disabled = true;
    try {
      const body = { kind, ...changed };
      if (id) body.id = id;
      else { body.name = name.value; if (kind !== "card") body.helpers = changed.helpers ?? !!it.helpers; }
      if (oddOk) body.odd_ok = true;
      const r = await call("save", body);
      app.dirty = null;
      await app.reload();
      toast("Saved.", { seconds: 3 });
      app.go({ page: "item", id: r.id }, true);
    } catch (err) {
      save.disabled = false;
      const why = err.why || "That could not be saved.";
      if (err.code === "odd") {
        oddOk = true;
        siteError.textContent = why; sitesBox?.setAttribute("aria-invalid", "true");
        error.textContent = why;
        save.lastChild.textContent = "Save anyway";
      } else if (sitesBox && (/address/i.test(err.code || "") || /address/i.test(why))) {
        siteError.textContent = why; sitesBox.setAttribute("aria-invalid", "true"); sitesBox.focus();
      } else error.textContent = why;
    }
  } }, parts, actions);

  function leave(then) {
    if (!buttons.isConnected) return;
    const stay = btn("Keep writing", { onclick: () => { error.textContent = ""; stayLine.replaceWith(buttons); name.focus(); } });
    const stayLine = h("div", { class: "line end" }, btn("Leave without saving", { class: "danger", onclick: then }), stay);
    error.textContent = "You have changes that are not saved.";
    buttons.replaceWith(stayLine);
    stay.focus();
  }

  return h("article", { class: "page" }, btn("Back", { class: "quiet back", onclick: goBack }, "back"),
    h("h1", { tabindex: "-1" }, id ? "Edit " + plain(it.name) : "New " + kind), form);
}
