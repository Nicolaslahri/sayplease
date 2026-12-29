// Adding and changing one thing, with the password maker.
import { call } from "./bridge.js";
import { h, fill, icon, btn, toggle, choices, oops, toast, onHide, plain, many } from "./dom.js";
import { meter, secretInput } from "./entry.js";
import { stock } from "./brands.js";
import { still, run, settle, lift, rectOf, SPRING, OUT } from "./fx.js";

const STRENGTH = ["Very easy to guess", "Easy to guess", "Okay", "Strong", "Very strong"];

function generator(use, closed) {
  const opt = { length: 20, words: false, symbols: true, digits: true };
  let made = "", turn = 0;
  const out = h("output", { class: "mono made" });
  const m = meter();
  const range = h("input", { type: "range", id: "len", min: "8", max: "64", value: "20", oninput: () => { opt.length = +range.value; make(); } });
  const len = h("label", { for: "len" });
  const box = (label, key) => h("label", { class: "tick-line" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { opt[key] = e.target.checked; make(); } }), label);
  const more = h("div", { class: "line" }, box("Symbols", "symbols"), box("Digits", "digits"));
  const kind = choices("Made of", [[false, "Characters"], [true, "Words"]], false, (on) => {
    opt.words = on;
    range.min = on ? "4" : "8"; range.max = on ? "10" : "64";
    opt.length = on ? 5 : 20; range.value = String(opt.length);
    more.hidden = on;
    make();
  });
  async function make() {
    const mine = ++turn;
    len.textContent = opt.words ? many(opt.length, "word") : many(opt.length, "character");
    try {
      const r = await call("generate", { ...opt });
      if (mine !== turn) return;
      made = r.value;
      fill(out, h("span", null, opt.words ? made : shades(made)));
      m.set(r.strength, STRENGTH[r.strength]);
    } catch (e) { oops(e); }
  }
  const el = h("div", { class: "generator", onkeydown: (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } } }, out, m,
    h("div", { class: "line made-acts" }, btn("Use this", { class: "primary", onclick: () => { const v = made, from = rectOf(out); close(false, () => use(v, from)); } }), btn("Another one", { onclick: make }, "dice")),
    kind, h("div", { class: "length" }, len, range), more);
  const off = onHide(() => close(true));
  // The paper is taken back up under the password box; quiet: gone at once, nothing secret stays behind.
  // taken: the password goes into its box, so it is not on the leaving paper too.
  function close(quiet, taken) {
    if (!el.isConnected) return;
    const holder = el.parentNode, pane = el.closest(".pane"), at = pane?.scrollTop, tall = el.offsetHeight;
    turn++; made = "";
    const copy = !quiet && !still() && el.cloneNode(true);
    if (copy && taken) copy.querySelector(".made").textContent = "";
    out.textContent = ""; el.remove(); off(); closed();
    taken?.(); // the page is as it will be: the box says where it ends up
    if (!copy) return;
    copy.inert = true;
    for (const x of copy.querySelectorAll("[id], [name]")) { x.removeAttribute("id"); x.removeAttribute("name"); }
    const to = pane?.scrollTop;
    holder.append(copy);
    if (pane) { pane.scrollTop = at; pane.scrollTo({ top: to, behavior: "smooth" }); } // no jump when the page gets shorter
    run(holder, [{ height: tall + "px", marginTop: "0px" }, { height: "0px", marginTop: "-14px" }], { duration: 300, easing: OUT }, () => copy.remove());
  }
  el.close = () => close();
  make();
  return el;
}
// Digits and symbols in their own colour: easier to read and to type over.
const shades = (v) => v.split(/(\d+|[^A-Za-z\d]+)/).filter(Boolean).map((p) => h("span", { class: /^\d/.test(p) ? "dig" : /^[A-Za-z]/.test(p) ? null : "sym" }, p));

// The new password travels from the paper it was made on into its box.
function fly(v, from, box) {
  if (still()) return;
  const to = rectOf(box), slip = h("div", { class: "pw-fly mono" }, shades(v));
  Object.assign(slip.style, { left: from.left + "px", top: from.top + from.height / 2 - 20 + "px", width: from.width + "px" });
  box.style.color = "transparent";
  lift(slip);
  run(slip, [{ transform: "none", width: from.width + "px", fontSize: "20px" }, { transform: `translate(${to.left + 4 - from.left}px, ${to.top + 4 - (from.top + from.height / 2 - 20)}px)`, width: to.width - 52 + "px", fontSize: "15px" }],
    { duration: 460, easing: SPRING }, () => { slip.remove(); box.style.color = ""; });
}

// The card that is being written. It shows what the boxes below say, and never a secret that is saved.
function cardOf(it, kind, id, boxes) {
  const part = (tag, cls, key) => h(tag, { class: cls, onclick: (e) => { e.stopPropagation(); boxes[key]?.().focus(); } });
  const name = part("p", "card-name", "name"), more = part("p", "card-more", "more");
  const num = part("p", "card-num mono", "number"), exp = part("span", "mono", "exp"), holder = part("span", null, "holder");
  const low = kind === "card" ? [num, h("div", { class: "card-foot" }, h("p", null, h("small", null, "Name on card"), holder), h("p", null, h("small", null, "Good until"), exp))] : more;
  const el = h("header", { class: "bigcard writing " + kind, "aria-hidden": "true", onclick: () => boxes.name().focus() },
    h("div", { class: "card-words" }, name, low), kind !== "login" && icon(kind, "card-kind"));
  const say = (to, text, blank = "") => { to.textContent = plain(text || blank); to.classList.toggle("blank", !text); };
  let wait = 0;
  const colour = () => {
    const site = boxes.site?.() || "", now = boxes.name().value;
    const same = id && now === it.name && site === (it.sites?.[0] || "");
    if (!id && (kind === "login" || kind === "key") && !now.trim() && !site) { el.className = el.className.replace(/ s-\w+/, "") + " s-chalk"; return; } // a blank card
    stock(el, same ? it : { kind, name: now, sites: site ? [/^[a-z]+:\/\//i.test(site) ? site : "https://" + site] : [] });
  };
  el.paint = (later) => {
    const now = boxes.name().value.trim(), site = (boxes.site?.() || "").replace(/^https:\/\//i, "").replace(/\/$/, "");
    say(name, now, "Name");
    name.classList.toggle("long", now.length > 26);
    if (kind === "card") {
      say(num, boxes.number().value, "•••• •••• •••• " + (it.last4 || "••••"));
      num.classList.toggle("blank", !boxes.number().value && !it.last4);
      say(exp, boxes.exp().value, "MM/YY");
      say(holder, boxes.holder().value);
    } else if (kind === "note") {
      const note = boxes.note();
      say(more, note.hidden ? "" : note.value, note.hidden ? "•••••••• ••••• •••••••" : "");
    } else if (kind === "key") {
      const dots = boxes.secret().value || id ? "••••••••••••" : "";
      fill(more, dots && h("span", { class: "mono" }, dots), [boxes.user().value, site].filter(Boolean).map((t) => h("span", null, plain(t))));
    } else say(more, site, "Address");
    // the colour waits for a pause in the typing: a card does not flicker from letter to letter
    clearTimeout(wait);
    if (later) wait = setTimeout(colour, 350); else colour();
  };
  return el;
}

const groupCard = (v) => v.replace(/\D/g, "").slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 ");
const groupDate = (v, back) => { const d = v.replace(/\D/g, "").slice(0, 4); return d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d.length === 2 && !back ? d + "/" : d; };

export async function editPage({ id, kind }, app) {
  const it = id ? await call("get", { id }) : { kind, sites: [], helpers: kind === "login" };
  kind = it.kind;
  const changed = {}; // only what was touched is sent; the rest stays as it was
  let oddOk = false;
  const mark = () => { app.dirty = leave; };
  const set = (k, v) => { changed[k] = v; mark(); };
  let n = 0;
  const control = (label, el, hint, input = el) => {
    input.id = input.id || "f" + ++n;
    return h("div", { class: "control" }, h("label", { for: input.id }, label), el, hint && h("small", null, hint));
  };
  // For secrets: an empty box means "leave it as it is".
  const input = (k, { shape, ...props } = {}, keep = false) => h("input", { type: "text", "data-k": k, autocomplete: "off", spellcheck: "false", ...props, oninput: (e) => {
    const box = e.target;
    if (shape && box.selectionStart === box.value.length) box.value = shape(box.value, /^delete/.test(e.inputType || ""));
    if (keep && !box.value) delete changed[k]; else changed[k] = box.value;
    mark();
  } });
  const saved = (has) => (has ? "Saved. Type to replace it" : "");
  const covered = (k, props) => { const b = secretInput({ class: "mono", ...props, oninput: () => { if (b.input.value) changed[k] = b.input.value; else delete changed[k]; mark(); } }); return b; };

  const nameError = h("p", { class: "error", role: "alert" });
  const name = input("name", { value: it.name || "", required: true, autofocus: !id && kind !== "login" });
  let named = !!id; // a name typed by hand is never changed
  name.addEventListener("input", () => { named = !!name.value; nameError.textContent = ""; name.removeAttribute("aria-invalid"); });
  const nameControl = h("div", { class: "control" }, control("Name", name), nameError);
  let sitesBox = null, siteControl = null;
  const siteError = h("p", { class: "error", role: "alert" });
  const grow = () => { sitesBox.style.height = "auto"; sitesBox.style.height = Math.min(170, sitesBox.scrollHeight + 2) + "px"; }; // a long address is never cut
  const noSite = h("small", { hidden: true }, "Without an address, helpers and Chrome cannot fill this in.");

  if (kind === "login" || kind === "key") {
    sitesBox = h("textarea", { rows: "1", spellcheck: "false", class: "mono", placeholder: "https://example.com", autofocus: !id && kind === "login", oninput: () => {
      set("sites", sitesBox.value);
      siteError.textContent = ""; sitesBox.removeAttribute("aria-invalid");
      oddOk = false; save.lastChild.textContent = "Save";
      grow();
      noSite.hidden = !!sitesBox.value.trim();
      if (!named && kind === "login") { const w = sitesBox.value.trim().match(/^(?:https?:\/\/)?(?:www\.)?([\p{L}\p{N}-]+)\.[\p{L}\p{N}.-]+/iu)?.[1] || ""; name.value = w && w[0].toUpperCase() + w.slice(1); if (w) changed.name = name.value; else delete changed.name; }
    }, onblur: () => { // "github.com" is what people type
      const v = sitesBox.value.split("\n").map((l) => (/^[^\s:/]+\.[^\s:/]+(\/\S*)?$/.test(l.trim()) ? "https://" + l.trim() : l)).join("\n");
      if (v !== sitesBox.value) { sitesBox.value = v; set("sites", v); grow(); card.paint(); }
    } });
    sitesBox.value = (it.sites || []).join("\n");
    requestAnimationFrame(() => sitesBox.isConnected && grow());
    siteControl = h("div", { class: "control" }, control("Address", sitesBox, kind === "key" ? "If it belongs to a site." : "SayPlease fills in only on this address. More than one? Put each on its own line."), siteError, kind === "login" && noSite);
  }

  let maker = null; // the password maker, while it is open
  const passwordBlock = () => {
    const pw = covered("password", { id: "pw", placeholder: saved(it.password) });
    const holder = h("div"), said = h("small", { role: "status" });
    const open = btn("Make a new one", { class: "link", "aria-expanded": "false", onclick: () => {
      if (maker) return maker.close();
      said.textContent = "";
      fill(open, icon("close"), h("span", null, "Close"));
      settle();
      maker = generator((v, from) => {
        pw.input.value = v; set("password", v); said.textContent = "New password filled in. Save to keep it.";
        block.scrollIntoView({ block: "nearest" });
        fly(v, from, pw.input);
      }, () => { maker = null; fill(open, icon("dice"), h("span", null, "Make a new one")); open.setAttribute("aria-expanded", "false"); if (holder.isConnected) open.focus({ preventScroll: true }); });
      open.setAttribute("aria-expanded", "true");
      holder.append(maker);
      // the paper comes down from under the box, and what stands below makes room for it
      const tall = holder.offsetHeight + 14, below = holder.nextElementSibling;
      const pane = form.closest(".pane"); // all of it in sight, above the pocket
      if (pane) {
        const r = rectOf(holder), p = rectOf(pane), by = Math.min(r.top - p.top - 8, r.bottom - (p.bottom - actions.offsetHeight - 8));
        if (by > 0) pane.scrollBy({ top: by, behavior: still() ? "auto" : "smooth" });
      }
      if (!still()) {
        run(maker, [{ clipPath: "inset(0 -8px 100% -8px)" }, { clipPath: "inset(0 -8px -8px -8px)" }], { duration: 340, easing: OUT });
        if (below) run(below, [{ transform: `translateY(${-tall}px)` }, { transform: "none" }], { duration: 340, easing: OUT });
      }
      maker.querySelector(".primary").focus({ preventScroll: true });
    } }, "dice");
    holder.className = "maker";
    const block = h("div", { class: "control" }, h("label", { for: "pw" }, "Password"), pw.el, open, said);
    return [block, holder];
  };

  const parts = [];
  let madeHere = null, secretBox = null;
  if (kind === "login") parts.push(...(id ? [nameControl, siteControl] : [siteControl, nameControl]), control("User name", input("user", { value: it.user || "" })));
  else parts.push(nameControl);
  if (kind === "login") { const [block, holder] = passwordBlock(); parts.push(block); madeHere = holder; }
  if (kind === "key") {
    const key = covered("secret", { placeholder: saved(!!id) });
    secretBox = key.input;
    parts.push(control("Key", key.el, null, key.input), control("Used by", input("user", { value: it.user || "" }), "An account or project name, if you like."), siteControl);
  }
  if (kind === "card") {
    const cvv = covered("cvv", { inputmode: "numeric", maxlength: "4", placeholder: id ? "Saved" : "" });
    parts.push(control("Card number", input("number", { class: "mono", inputmode: "numeric", shape: groupCard, placeholder: it.last4 ? "Saved, ends in " + it.last4 : "" }, true)));
    parts.push(h("div", { class: "two" },
      control("Good until", input("exp", { class: "mono", value: it.exp || "", placeholder: "MM/YY", inputmode: "numeric", shape: groupDate })),
      control("Security number", cvv.el, null, cvv.input)));
    parts.push(control("Name on card", input("holder", { value: it.holder || "" })));
  }

  const note = h("textarea", { rows: kind === "note" ? "10" : "3", oninput: () => set("note", note.value) });
  const noteControl = control(kind === "note" ? "Text" : "Note", note);
  if (it.note) {
    note.hidden = true;
    const open = btn("Show the note to change it", { onclick: async () => {
      try {
        const r = await call("reveal", { id, field: "note" });
        note.value = r.value; note.hidden = false; open.remove(); note.focus(); card.paint();
        onHide(() => {
          if ("note" in changed) return; // half-written text is not thrown away
          note.value = ""; note.hidden = true; noteControl.append(open); card.paint();
        });
      } catch (e) { oops(e); }
    } }, "eye");
    note.hidden = true;
    noteControl.append(open);
  }

  // What most logins never need is folded away.
  const rest = [];
  if (kind === "login") {
    const code = input("code", { class: "mono", placeholder: saved(it.code) }, true);
    rest.push(control("Code setup key", code, "The site shows it when you turn on codes. A link starting with otpauth:// works too."));
    if (it.code) rest.push(toggle("Remove the saved code", false, (on) => { if (on) { changed.code = ""; code.value = ""; } else delete changed.code; code.disabled = on; mark(); }));
  }
  if (kind === "login" || kind === "key") rest.push(toggle("Also on addresses under this one", !!it.subdomains, (on) => set("subdomains", on), "For example login.example.com under example.com."));
  if (kind !== "card") rest.push(toggle("Helpers may ask for this " + kind, !!it.helpers, (on) => set("helpers", on), "You are asked each time."));
  const sheet = (...kids) => h("div", { class: "written" }, kids);
  let more = null; // the second sheet
  if (kind === "note" || kind === "card") { parts.push(noteControl); if (rest.length) more = sheet(rest); }
  else {
    const body = h("div", { class: "fold-body", hidden: true }, noteControl, rest);
    const fold = h("button", { type: "button", class: "fold", "aria-expanded": "false", onclick: () => { body.hidden = !body.hidden; fold.setAttribute("aria-expanded", String(!body.hidden)); } },
      icon("next"), h("span", null, kind === "login" ? "Note, code and helpers" : "Note and helpers"));
    more = sheet(fold, body);
    more.classList.add("folding");
  }

  const error = h("p", { class: "error", role: "alert" });
  const save = btn("Save", { type: "submit", class: "primary" });
  const goBack = () => app.go(id ? { page: "item", id } : { page: "list" });
  const buttons = h("div", { class: "line end" }, btn("Cancel", { onclick: goBack }), save);
  const actions = h("div", { class: "actions" }, h("div", { class: "actions-in" }, error, buttons));
  const wrong = (line, box, why) => { line.textContent = why; box.setAttribute("aria-invalid", "true"); box.focus({ preventScroll: true }); box.closest(".control").scrollIntoView({ block: "center" }); };
  const form = h("form", { class: "edit", novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = siteError.textContent = nameError.textContent = "";
    if (!name.value.trim()) return wrong(nameError, name, "Give it a name first.");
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
      if (err.code === "odd" && sitesBox) {
        oddOk = true;
        wrong(siteError, sitesBox, why);
        save.lastChild.textContent = "Save anyway";
      } else if (sitesBox && (/address/i.test(err.code || "") || /address/i.test(why))) wrong(siteError, sitesBox, why);
      else error.textContent = why;
    }
  } }, sheet(parts), madeHere, more);

  function leave(then) {
    if (!buttons.isConnected) return;
    const stay = btn("Keep writing", { class: "outline", onclick: () => { error.textContent = ""; stayLine.replaceWith(buttons); name.focus(); } });
    const stayLine = h("div", { class: "line end" }, btn("Leave without saving", { class: "danger", onclick: then }), stay);
    error.textContent = "You have changes that are not saved.";
    buttons.replaceWith(stayLine);
    stay.focus();
  }
  save.setAttribute("form", form.id = "edit-form");
  if (kind === "login" && !id) form.addEventListener("input", (e) => { if (e.target !== sitesBox) noSite.hidden = !!sitesBox.value.trim(); });

  const box = (k) => () => form.querySelector(`[data-k="${k}"]`);
  const card = cardOf(it, kind, id, {
    name: () => name, site: sitesBox && (() => sitesBox.value.trim().split("\n")[0].trim()),
    number: box("number"), exp: box("exp"), holder: box("holder"), user: box("user"), secret: () => secretBox,
    note: () => note,
  });
  card.paint();
  form.addEventListener("input", () => card.paint(true));

  const page = h("article", { class: "page has-actions edit-page", onkeydown: (e) => { // the same as Cancel, also from inside a box
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault(); e.stopPropagation();
    if (maker) return maker.close();
    if (!buttons.isConnected) { error.textContent = ""; page.querySelector(".actions .line").replaceWith(buttons); return name.focus(); }
    goBack();
  } }, h("div", { class: "page-top" }, btn("Back", { class: "quiet back", onclick: goBack }, "back"),
    h("h1", { tabindex: "-1", "aria-label": id ? "Edit " + plain(it.name) : null }, id ? "Edit " + kind : "New " + kind)), card, form, actions);
  // A new card is laid down where it belongs, as the page arrives. One that is changed is already there.
  if (!id) requestAnimationFrame(() => !still() && card.isConnected && run(card, [{ transform: "rotate(-3deg) scale(.91)" }, { transform: "none" }], { delay: 220, duration: 460 }));
  return page;
}
