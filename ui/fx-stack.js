// The stack of cards in the list: closing up, drawing one out, putting it back.
// Cards keep their order at every moment, so none ever goes through another.
import { h } from "./dom.js";
import { still, OUT, IN, flights, settle, run, rectOf, floorOf, place, ghost, lift, snapshot, stripOf, grow } from "./fx.js";

const down = (y) => ({ transform: `translateY(${y}px)` });
const PUT = { transform: "none" };

// The stack changes (search, filter, order). What stays slides to its new place. What leaves is covered by the card
// below it as the stack closes up; what comes appears from under that card.
export function restack(list, redraw) {
  const before = still() ? [] : snapshot(list); // where the cards are at this moment, also in the middle of a movement
  settle();
  redraw();
  if (still()) return;
  const after = snapshot(list), floor = rectOf(list).bottom;
  const was = new Map(before.map((c) => [c.id, c])), is = new Map(after.map((c) => [c.id, c]));
  const opts = { duration: 320, easing: OUT };
  after.forEach((c, i) => {
    const next = after.slice(i + 1).find((x) => was.has(x.id));
    const from = was.get(c.id)?.r.top ?? (next ? was.get(next.id).r.top : floor);
    if (Math.abs(from - c.r.top) > 1) run(c.box, [down(from - c.r.top), PUT], opts);
  });
  const gone = before.filter((c) => !is.has(c.id));
  if (!gone.length) return;
  const well = h("div", { class: "fx-well", "aria-hidden": "true" }), box = rectOf(list); // behind the stack
  place(well, { left: list.offsetLeft, top: list.offsetTop, width: box.width, height: box.height });
  list.parentNode.insertBefore(well, list);
  flights.add(function end() { flights.delete(end); well.remove(); });
  let open = gone.length;
  for (const c of gone) {
    const next = before.slice(before.indexOf(c) + 1).find((x) => is.has(x.id));
    const cover = next && is.get(next.id).r, to = cover ? cover.top + 3 : floor;
    const g = ghost(c.el, { left: c.r.left - box.left, top: c.r.top - box.top, width: c.r.width, height: c.r.height });
    well.append(g);
    if (cover) run(g, [{ height: c.r.height + "px" }, { height: Math.min(c.r.height, cover.height - 8) + "px" }], opts); // nothing of it looks out from under
    run(g, [PUT, down(to - c.r.top)], next ? opts : { duration: 260, easing: IN }, () => { g.remove(); if (!--open) well.remove(); });
  }
}

/* A card is drawn out of the stack and becomes the opened login. The stack parts at that card:
   what lies above goes up and away, what lies below sinks into the pocket, and the paper comes up from there. */
export function drawOut({ cards, id, big, sheet, lid, head }) {
  const picked = cards.find((c) => c.id === id);
  if (still() || !picked) return;
  const to = rectOf(big), covered = !picked.el.offsetParent; // narrow: the page takes the place of the stack
  const parts = [...sheet.children].filter((x) => !x.contains(big));
  if (covered) {
    const floor = lid ? lid.r.top : innerHeight, away = to.top - picked.r.top - to.height;
    for (const c of cards) {
      if (c === picked) continue;
      const g = lift(ghost(c.el, c.r)), above = c.r.top < picked.r.top;
      run(g, [PUT, down(above ? away : floor - c.r.top + 60)], { duration: above ? 360 : 240, easing: above ? OUT : IN }, () => g.remove());
    }
    if (head) { const g = lift(head.el); run(g, [PUT, down(away)], { duration: 360, easing: OUT }, () => g.remove()); }
    if (lid) { const g = lift(lid.el); run(g, [PUT, down(lid.r.height + 12)], { duration: 200, delay: 200, easing: IN }, () => g.remove()); }
    const back = sheet.querySelector(".page-top");
    if (back?.offsetHeight) run(back, [down(-rectOf(back).bottom), PUT], { duration: 240, delay: 170, easing: OUT });
    // everything that is written comes up as one sheet
    const first = parts.map((p) => rectOf(p)).filter((r) => r.height && r.top > to.top).sort((a, b) => a.top - b.top)[0];
    for (const p of parts) if (first && rectOf(p).top > to.top) run(p, [down(innerHeight - first.top), PUT], { duration: 420, delay: 90, easing: OUT });
  }
  const g = lift(ghost(big, to)), name = g.querySelector("h1"), tools = g.querySelector(".card-tools");
  const small = picked.el, opts = { duration: 420, easing: OUT };
  g.classList.add("flying");
  big.style.opacity = "0"; // not hidden: it must be able to take the focus
  grow(g, { ...picked.r.toJSON(), height: picked.strip }, to, opts); // only as much of it as was in sight: the next card's name is not covered
  between(g, small, big, "padding", opts);
  if (name) between(name, small.querySelector(".name"), big.querySelector("h1"), "fontSize", opts);
  if (tools) run(tools, [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 180, delay: 170, easing: OUT });
  run(g, [PUT, PUT], opts, () => { g.remove(); big.style.opacity = ""; });
}
// One measure of a flying card goes from what it is in the stack to what it is outside, or back.
function between(el, a, b, what, opts) {
  run(el, [{ [what]: getComputedStyle(a)[what] }, { [what]: getComputedStyle(b)[what] }], opts);
}

/* And back into its own place: the paper sinks, the stack closes around the card. from: copies taken before the page changed. */
export function slideBack({ from, list, id, uncovered, pocket, head }) {
  if (still() || !from) return;
  const row = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!row) { // it was thrown away: it falls, a little crooked, and the stack comes back without it
    const g = lift(from.el);
    if (uncovered) takeOut({ list, pocket, head, paper: from.paper });
    return void run(g, [PUT, { transform: `translateY(${innerHeight - from.r.top + 40}px) rotate(7deg)` }], { duration: 380, easing: IN }, () => g.remove());
  }
  row.scrollIntoView({ block: "nearest" });
  for (const a of row.closest(".row-box").getAnimations()) a.finish(); // it stood a little to the side while it was open; measured where it will lie
  const to = rectOf(row), opts = { duration: 380, easing: OUT };
  if (uncovered) {
    const floor = floorOf(pocket), away = from.r.top - to.top - from.r.height;
    const paper = from.paper;
    list.before(paper); // behind the stack: the cards close over it
    run(paper, [PUT, down(innerHeight)], { duration: 260, easing: IN }, () => paper.remove());
    for (const c of snapshot(list)) if (c.el !== row) run(c.box, [down(c.r.top < to.top ? away : floor - c.r.top + 60), PUT], opts);
    for (const x of head) run(x, [down(away), PUT], opts);
    run(pocket, [down(pocket.offsetHeight + 12), PUT], { duration: 240, easing: OUT });
  }
  // it looks like a card of the stack from the first moment, so nothing changes when it lands
  const g = lift(ghost(row, to));
  g.classList.add("flying");
  const home = row.closest(".row-box"); // with the buttons that lie on it
  home.style.opacity = "0";
  // It arrives as tall as what will be in sight of it; before it stops its own row stands beneath it, already under the next card.
  grow(g, from.r, { ...to.toJSON(), height: stripOf(row, to) }, opts);
  run(home, [{ opacity: 0 }, { opacity: 0 }], { duration: 230 }, () => { home.style.opacity = ""; });
  run(g, [{ padding: from.padding }, { padding: getComputedStyle(row).padding }], opts);
  run(g.querySelector(".name"), [{ fontSize: from.size }, { fontSize: getComputedStyle(row.querySelector(".name")).fontSize }], opts);
  run(g, [PUT, PUT], opts, () => g.remove());
}

// From the stack to a page that is no card: the cards sink into the pocket and the page is laid down.
export function putAway({ cards, page, lid, head }) {
  if (still()) return;
  const floor = lid ? lid.r.top : innerHeight;
  for (const c of cards) { const g = lift(ghost(c.el, c.r)); run(g, [PUT, down(floor - c.r.top + 60)], { duration: 240, easing: IN }, () => g.remove()); }
  if (head) { const g = lift(head.el); run(g, [PUT, down(-head.r.height - 20)], { duration: 170, easing: IN }, () => g.remove()); }
  run(page, [{ transform: "translateY(-34px)", clipPath: "inset(0 -40px 100% -40px)" }, { transform: "none", clipPath: "inset(0 -40px -40px -40px)" }], { duration: 340, delay: 150, easing: OUT });
}

// Back to the stack from such a page: the page is taken up and away, and the cards come out of the pocket, all together.
export function takeOut({ list, pocket, head, paper }) {
  if (still()) return;
  if (paper) { list.before(paper); run(paper, [PUT, down(-paper.offsetHeight - 40)], { duration: 320, easing: "cubic-bezier(.45, 0, .25, 1)" }, () => paper.remove()); } // behind the cards that come up
  const floor = floorOf(pocket);
  for (const c of snapshot(list)) run(c.box, [down(floor - c.r.top + 60), PUT], { duration: 340, easing: OUT });
  for (const x of head) run(x, [down(-120), PUT], { duration: 320, delay: paper ? 80 : 0, easing: OUT });
}
