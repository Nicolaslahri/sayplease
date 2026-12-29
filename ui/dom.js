// Small helpers: building elements, icons, messages, and hiding secrets again.
import { call } from "./bridge.js";
import { stock } from "./brands.js";

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids);
  return el;
}
export function add(el, kids) {
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : String(k));
  return el;
}
export const fill = (el, ...kids) => { el.textContent = ""; return add(el, kids); };

const PATHS = { // outline paths from the owner's own icon sets, 24 by 24; the first is the sign of the app
  sayplease: "M5.54 16.67L4.29 20.4L7.85 18.59A8.9 8.9 0 1 0 5.54 16.67ZM12.36 6.04A2.1 2.1 0 0 1 13.36 9.99L14.75 15.49L9.96 15.49L11.35 9.99A2.1 2.1 0 0 1 12.36 6.04Z",
  search: "M3 10.5a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0M16 16l4.5 4.5",
  plus: "M5 12h14M12 5v14",
  lock: "M8 10V7a4 4 0 0 1 8 0v3M6.5 10h11a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1 -2.5 2.5h-11a2.5 2.5 0 0 1 -2.5 -2.5v-6a2.5 2.5 0 0 1 2.5 -2.5zM12 14.5v2",
  back: "M15.5 5l-7 7 7 7",
  next: "M8.5 5l7 7-7 7",
  check: "M4 12.5l5 5L20 6.5",
  close: "M6 6l12 12M18 6L6 18",
  copy: "M11 8h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2M12.5 13.5h5M12.5 17.5h3",
  eye: "M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7zM9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  eyeoff: "M10 5.5Q11 5 12 5c4 0 7.5 2.5 10 7q-1.2 2.2-2.8 3.8M14 18.5Q13 19 12 19c-4 0-7.5-2.5-10-7q1.8-3.2 4.3-5M10 10a3 3 0 0 0 4 4M4 4l16 16",
  code: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 12h4M12 12V6",
  passkey: "M5 7.5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M2.5 20.5c0-4 3-6 6.5-6 1.5 0 3 .5 4 1M14 11.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0M17.5 15v5l1.5 1.5 1.5-1.5-1.5-1.5",
  login: "M8 7.5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M4 21v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1zM9.5 15.5l2.5 2.5 2.5-2.5",
  warn: "M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4.5M12 17v.01",
  wallet: "M6 7h12a3 3 0 0 1 3 3v7a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-7a3 3 0 0 1 3 -3zM5 7.5l10.5-4a1.5 1.5 0 0 1 2 1.5v2M21 11h-4.5a2.5 2.5 0 0 0 0 5H21",
  pulse: "M21.8 10A10 10 0 1 0 14 21.8M12 6v6l3.5 2M15.5 18.5l2.5 2.5 4.5-5",
  shield: "M12 2.5l8 3V11c0 5-3 8.5-8 10.5-5-2-8-5.5-8-10.5V5.5zM8.5 11.5l2.5 2.5 4.5-4.5",
  gear: "M10.4 2.5h3.2l.5 2.7 1.5.6 2.3-1.6 2.3 2.3-1.6 2.3.6 1.5 2.3.5v2.4l-2.3.5-.6 1.5 1.6 2.3-2.3 2.3-2.3-1.6-1.5.6-.5 2.7h-3.2l-.5-2.7-1.5-.6-2.3 1.6-2.3-2.3 1.6-2.3-.6-1.5-2.3-.5v-2.4l2.3-.5.6-1.5-1.6-2.3 2.3-2.3 2.3 1.6 1.5-.6zM9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  edit: "M4 16L15.5 4.5a2.8 2.8 0 0 1 4 4L8 20l-5 1zM13.5 6.5l4 4M4 16l4 4",
  trash: "M6 6l1 13.5A1.6 1.6 0 0 0 8.5 21h7a1.6 1.6 0 0 0 1.5-1.5L18 6zM4 6h16M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10.5v6M14 10.5v6",
  star: "M12 2.5l2.9 6 6.6 1-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-1z",
  card: "M5 5h14a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-14a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3zM2 10h20M6 15h4",
  note: "M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM21 15h-5a1 1 0 0 0-1 1v5M7 8h10M7 12h6",
  key: "M3 16a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M11.5 12.5l9-9M17 7l3 3M14.5 9.5l2 2M6.5 16a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0",
  dice: "M4.5 10h6a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1 -2.5 2.5h-6a2.5 2.5 0 0 1 -2.5 -2.5v-6a2.5 2.5 0 0 1 2.5 -2.5zM9 10V5.5A2.5 2.5 0 0 1 11.5 3h8A2.5 2.5 0 0 1 22 5.5v6a2.5 2.5 0 0 1-2.5 2.5H13v-1.5a2.5 2.5 0 0 0-2.5-2.5zM5 13.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0M9 17.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0M15.5 8.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  open: "M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4M14 4h6v6M20 4l-9 9",
  broom: "M9 11h6l3 10H6zM12 2v9M10 21v-3M14 21v-3M8 14h8",
  undo: "M5 9h9a5.5 5.5 0 0 1 0 11H9M9 5L5 9l4 4",
  save: "M3 15v3a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-3M12 3v12M7 10l5 5 5-5",
  chrome: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 2c2.7 2.7 4 6.2 4 10s-1.3 7.3-4 10c-2.7-2.7-4-6.2-4-10s1.3-7.3 4-10zM2 12h20",
  link: "M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7L12 17.7",
  view: "M4 7h16M7 12h10M10 17h4",
};
export function icon(name, cls) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", cls ? "i " + cls : "i");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", PATHS[name] || "");
  s.append(p);
  if (name === "sayplease") p.setAttribute("fill-rule", "evenodd");
  return s;
}

export const sr = (text) => h("span", { class: "sr" }, text);
export const btn = (label, props = {}, ic) => h("button", { type: "button", ...props, class: "btn " + (props.class || "") }, ic && icon(ic), label && h("span", null, label));
export const iconBtn = (ic, label, props = {}) => h("button", { type: "button", ...props, class: "icon " + (props.class || ""), "aria-label": label, title: label }, icon(ic));

export function toggle(label, checked, onchange, hint) {
  const input = h("input", { type: "checkbox", role: "switch", checked, onchange: () => onchange(input.checked, input) });
  return h("label", { class: "switch" }, h("span", { class: "switch-text" }, h("span", null, label), hint && h("small", null, hint)), input);
}

// A thing as a very small card of its own colour, for lines of text. Nothing is loaded from the site.
export function tile(it, big) {
  const special = { card: "card", note: "note", key: "key" }[it.kind];
  return stock(h("span", { class: big ? "tile big" : "tile", "aria-hidden": "true" }, special ? icon(special) : (Array.from((it.name || "?").trim())[0] || "?").toUpperCase()), it);
}

// A small menu under a button. entries: { label, icon, on, run, checked } or "-" for a line between.
export function menuUnder(button, entries) {
  const box = h("div", { class: "menu", role: "menu", hidden: true });
  const wrap = h("div", { class: "has-menu" }, button, box);
  const all = () => [...box.querySelectorAll("button")];
  const show = (on) => {
    if (on) fill(box, entries().map((x) => x === "-" ? h("hr") : x.title ? h("p", { class: "menu-title" }, x.title)
      : h("button", { type: "button", role: x.checked === undefined ? "menuitem" : "menuitemradio", "aria-checked": x.checked === undefined ? null : String(x.checked), onclick: () => { show(false); button.focus(); x.run(); } },
        x.icon && icon(x.icon), h("span", null, x.label), x.checked && icon("check", "tick"))));
    box.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
    if (on) (box.querySelector('[aria-checked="true"]') || all()[0]).focus({ focusVisible: false });
  };
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => show(box.hidden));
  wrap.addEventListener("keydown", (e) => {
    const list = all(), i = list.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (box.hidden) { if (e.key === "ArrowUp") return; e.preventDefault(); return show(true); }
      e.preventDefault();
      list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length].focus();
    }
    if (e.key === "Escape" && !box.hidden) { e.preventDefault(); e.stopPropagation(); show(false); button.focus(); }
  });
  wrap.addEventListener("focusout", (e) => { if (!wrap.contains(e.relatedTarget)) { box.hidden = true; button.setAttribute("aria-expanded", "false"); } });
  return wrap;
}

// A few answers side by side: one press, and the one that counts is always in sight.
let radios = 0;
export function choices(label, options, value, onpick) {
  const name = "pick" + ++radios;
  return h("fieldset", { class: "segments" }, h("legend", null, label), h("div", { class: "segment-row" }, options.map(([v, text]) =>
    h("label", null, h("input", { type: "radio", name, checked: v === value, onchange: () => onpick(v) }), h("span", null, text)))));
}

// Characters that could hide or reorder text are written out, so what is read is what is there.
export const plain = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`);

// Small messages. They wait while the pointer or the focus is on them; Ctrl+Z is Undo as long as one is offered.
let toastTimer, takeBack = null, reached = false, born = 0;
export function toast(text, { undo, seconds = 5, bar = false, bad = false } = {}) {
  const box = document.getElementById("toast");
  const gone = () => { clearTimeout(toastTimer); takeBack = null; fill(box); document.body.classList.remove("toasting"); };
  const run = undo && (() => { gone(); undo(); });
  const line = bar && h("i", { class: "drain" });
  if (line) line.style.animationDuration = seconds + "s";
  let left = seconds * 1000, since = Date.now();
  const wait = () => { clearTimeout(toastTimer); since = Date.now(); toastTimer = setTimeout(gone, left); };
  const hold = () => { clearTimeout(toastTimer); left = Math.max(1500, left - (Date.now() - since)); };
  gone();
  takeBack = run; reached = false; born = Date.now();
  fill(box, h("div", { class: bad ? "msg bad" : "msg", role: bad ? "alert" : null, onmouseenter: hold, onmouseleave: wait, onfocusin: hold, onfocusout: wait },
    bad && icon("warn"), h("span", null, text), undo && btn("Undo", { class: "undo", title: "Undo (Ctrl+Z)", "aria-keyshortcuts": "Control+z", onclick: run }),
    iconBtn("close", "Close this message", { onclick: gone }), line));
  document.body.classList.add("toasting");
  wait();
}
// Going somewhere else ends a message about the place before; one with Undo, or one said just now, stays.
export function pageLeft() { if (!takeBack && Date.now() - born > 700) document.querySelector("#toast .icon")?.click(); }
document.addEventListener("keydown", (e) => {
  if (!takeBack || document.getElementById("over").firstChild) return;
  if (e.key === "Tab" && !e.shiftKey && !reached) { reached = true; const b = document.querySelector("#toast .undo"); if (b !== document.activeElement) { e.preventDefault(); return b.focus(); } } // the next stop, while it is there
  const writing = e.target.matches?.("input:not([type=checkbox]):not([type=radio]), textarea") && e.target.value;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !writing) { e.preventDefault(); takeBack(); }
});
export const oops = (e) => toast(e?.why || "Something went wrong. Please try again.", { seconds: 8, bad: true });

// Everything that shows a secret registers how to hide itself.
const open = new Set();
export function onHide(fn) { open.add(fn); return () => open.delete(fn); }
export function hideAll() { for (const fn of [...open]) fn(); open.clear(); }
window.addEventListener("blur", hideAll);
document.addEventListener("visibilitychange", () => { if (document.hidden) hideAll(); });

export async function copy(id, field, what) {
  try {
    const r = await call("copy", { id, field });
    const s = r?.clears_in;
    toast(s && field !== "user" ? `${what} copied. It leaves the clipboard in ${s} seconds.` : `${what} copied.`, { seconds: s ? Math.min(s, 6) : 4, bar: !!s && field !== "user" });
    return true;
  } catch (e) { oops(e); }
}

// The sealed window never answers a script that wants the clipboard, so this does not wait for long.
const write = (text) => Promise.race([navigator.clipboard.writeText(text), new Promise((_, no) => setTimeout(no, 250))]);

// A copy button for words that stand open on the page. It answers with a tick.
export function copyOpen(value, text, label) {
  const b = iconBtn("copy", label, { onclick: async () => {
    try { await write(text); ticked(b); }
    catch { getSelection().selectAllChildren(value); toast("Press Ctrl+C to copy it.", { seconds: 5 }); }
  } });
  return b;
}
export function ticked(b) { fill(b, icon("check")); clearTimeout(b.timer); b.timer = setTimeout(() => fill(b, icon("copy")), 1600); }

// Words that are no secret. The sealed window may not reach the clipboard by itself: then they are marked, ready for Ctrl+C.
export async function copyText(text, button) {
  const say = (t) => { const old = button.dataset.old ||= button.lastChild.textContent; button.lastChild.textContent = t; clearTimeout(button.timer); button.timer = setTimeout(() => { button.lastChild.textContent = old; }, 4000); };
  try { await write(text); say("Copied"); }
  catch {
    const box = h("input", { class: "mono for-copy", readonly: true, value: text, "aria-label": "Press Ctrl+C to copy", onblur: () => box.replaceWith(button) });
    button.replaceWith(box); box.focus(); box.select();
    toast("Press Ctrl+C to copy it.", { seconds: 5 });
  }
}

export function ago(t) {
  if (!t) return "Never";
  const d = new Date(t * 1000), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days <= 0) return "Today, " + clock(t);
  if (days === 1) return "Yesterday, " + clock(t);
  if (days < 7) return days + " days ago";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
export const clock = (t) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
// "Today" reads "today" inside a sentence; month names keep their capital.
export const later = (s) => s.replace(/^(Today|Yesterday|Never)/, (w) => w.toLowerCase());
export const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
export const many = (n, one, more = one + "s") => `${n} ${n === 1 ? one : more}`;
