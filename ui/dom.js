// Small helpers: building elements, icons, messages, and hiding secrets again.
import { call } from "./bridge.js";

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

const PATHS = {
  sayplease: "M4 5h16v11.5h-9L7 20v-3.5H4zM12 8a1.8 1.8 0 0 1 .8 3.4v2.3h-1.6v-2.3A1.8 1.8 0 0 1 12 8z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM16.5 16.5 21 21",
  plus: "M12 5v14M5 12h14",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  eye: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z",
  eyeoff: "M4 4l16 16M10 5.7A9 9 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17 17 0 0 1-3 3.6M6.5 7C3.6 9 2 12 2 12s3.6 6.5 10 6.5a10 10 0 0 0 4-.8",
  code: "M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM12 8v4l3 2",
  passkey: "M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 20c0-3.6 2.8-5.8 6.5-5.8 1 0 2 .2 2.8.5M18 14a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 14v7l2-2-2-1.5",
  warn: "M12 4 22 20H2zM12 10v4.5M12 17.3v.2",
  wallet: "M4 5h16v14H4zM4 10h16M15 14.5h2",
  pulse: "M4 6h16M4 12h10M4 18h13",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  gear: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  star: "M12 4l2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.8 5.4-.7z",
  card: "M3 6h18v12H3zM3 10h18",
  note: "M6 3h9l4 4v14H6zM9 12h7M9 16h7",
  key: "M8 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h9M18 12v4M21 12v3",
  dice: "M4 4h16v16H4zM8.5 8.5v.1M15.5 15.5v.1M12 12v.1",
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
  return s;
}

export const sr = (text) => h("span", { class: "sr" }, text);
export const btn = (label, props = {}, ic) => h("button", { type: "button", ...props, class: "btn " + (props.class || "") }, ic && icon(ic), label && h("span", null, label));
export const iconBtn = (ic, label, props = {}) => h("button", { type: "button", ...props, class: "icon " + (props.class || ""), "aria-label": label, title: label }, icon(ic));

export function toggle(label, checked, onchange, hint) {
  const input = h("input", { type: "checkbox", role: "switch", checked, onchange: () => onchange(input.checked, input) });
  return h("label", { class: "switch" }, h("span", { class: "switch-text" }, h("span", null, label), hint && h("small", null, hint)), input);
}

// Letter tile: nothing is loaded from the site.
export function tile(it, big) {
  const name = (it.name || "?").trim();
  let n = 0; for (const c of name) n = (n * 31 + c.codePointAt(0)) >>> 0;
  const special = { card: "card", note: "note", key: "key" }[it.kind];
  return h("span", { class: `tile t${n % 6}${big ? " big" : ""}`, "aria-hidden": "true" }, special ? icon(special) : (Array.from(name)[0] || "?").toUpperCase());
}

// Characters that could hide or reorder text are written out, so what is read is what is there.
export const plain = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`);

let toastTimer;
export function toast(text, { undo, seconds = 5, bar = false } = {}) {
  const box = document.getElementById("toast");
  clearTimeout(toastTimer);
  const line = bar && h("i", { class: "drain" });
  if (line) line.style.animationDuration = seconds + "s";
  fill(box, h("div", { class: "msg" }, h("span", null, text), undo && btn("Undo", { class: "quiet brass", onclick: () => { fill(box); undo(); } }), line));
  toastTimer = setTimeout(() => fill(box), seconds * 1000);
}
export const oops = (e) => toast(e?.why || "Something went wrong. Please try again.", { seconds: 7 });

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
    toast(s ? `${what} copied. It leaves the clipboard in ${s} seconds.` : `${what} copied.`, { seconds: s ? Math.min(s, 6) : 4, bar: !!s });
  } catch (e) { oops(e); }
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
