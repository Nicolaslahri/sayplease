// Movement. Cards are copied into a layer of their own and fly there; the real page is already in place
// underneath, so nothing ever waits and the next press simply clears the layer.
import { h } from "./dom.js";

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// a damped spring, settles with a very small overshoot
export const SPRING = "linear(0, .009, .035 2.1%, .141 4.4%, .464 9.7%, .712 14.9%, .862 19.9%, .949 25%, .994 30.4%, 1.012 36.5%, 1.012 45%, 1.003 60%, 1)";
export const OUT = "cubic-bezier(.22, 1, .36, 1)";
export const IN = "cubic-bezier(.5, 0, .75, .4)";

let layer = null;
export const flights = new Set(); // what each running movement must undo

function stage() {
  if (!layer?.isConnected) { layer = h("div", { id: "fx", "aria-hidden": "true" }); layer.inert = true; document.body.append(layer); }
  return layer;
}
// While cards move they pass under a pointer that lies still: nothing may light up then (see .moving in list.css).
let running = 0;
const count = (n) => { running += n; document.body.classList.toggle("moving", running > 0); };
export function settle() {
  for (const end of [...flights]) end();
}
// Runs keyframes and cleans up when done or when something else starts.
export function run(el, frames, opts, after) {
  const a = el.animate(frames, { fill: "both", easing: SPRING, duration: 420, ...opts });
  const end = () => { if (!flights.delete(end)) return; count(-1); a.cancel(); after?.(); };
  flights.add(end); count(1);
  a.finished.then(end, () => {});
  return a;
}
export const rectOf = (el) => el.getBoundingClientRect();
// where cards disappear to: the top of the pocket, or the bottom of the window when the pocket is away
export const floorOf = (pocket) => pocket?.offsetHeight ? rectOf(pocket).top : innerHeight;
export const place = (el, r) => Object.assign(el.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });

// A lifeless copy of an element, laid exactly where it is.
export function ghost(el, r = rectOf(el)) {
  const g = el.cloneNode(true);
  g.removeAttribute("id");
  for (const x of g.querySelectorAll("[id]")) x.removeAttribute("id");
  g.classList.add("ghost");
  place(g, r);
  return g;
}
export function lift(g) { stage().append(g); return g; }

/* How much of a card in the stack is not covered by the next one. */
export function stripOf(row, r = rectOf(row)) {
  const box = row.closest(".row-box"), next = box?.nextElementSibling;
  return next ? next.offsetTop - box.offsetTop : r.height;
}

/* Every card on screen, remembered before the page changes. */
export function snapshot(list) {
  const box = rectOf(list);
  if (!box.height) return [];
  const out = [];
  for (const el of list.querySelectorAll(".row, .group")) {
    const r = rectOf(el);
    if (r.bottom < box.top || r.top > box.bottom + 24) continue; // the shadow of the one just out of sight still shows
    const holder = el.closest(".row-box") || el;
    out.push({ el, box: holder, id: el.dataset.id || el.textContent, r, strip: stripOf(el, r) }); // box: with the buttons that lie on the card
  }
  return out;
}

export const grow = (el, from, to, opts) => {
  const box = (r) => ({ left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  run(el, [box(from), box(to)], opts);
};

export function rise(el, dy = 24) {
  if (still() || !el) return;
  run(el, [{ transform: `translateY(${dy}px)`, clipPath: "inset(0 -40px 30% -40px)" }, { transform: "none", clipPath: "inset(0 -40px -40px -40px)" }], { duration: 300, easing: OUT });
}
