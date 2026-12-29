// The closed wallet: the strap, the cards inside, opening and closing.
import { h } from "./dom.js";
import { still, OUT, IN, settle, run, rectOf, ghost, lift, snapshot } from "./fx.js";

/* The closed wallet: cards showing above a stitched front, held by a strap with a press stud.
   "empty" is the wallet without cards, its strap open; "new" is that wallet shut. */
export function walletArt(kind) {
  return h("div", { class: kind === "empty" ? "wallet empty" : "wallet", "aria-hidden": "true" },
    h("div", { class: "wallet-back" }),
    !kind && ["s-tomato", "s-sun", "s-sky", "s-berry"].map((s) => h("i", { class: `peek ${s}` })),
    h("div", { class: "wallet-front" }, h("i", { class: "pin" }), h("img", { class: "wallet-name", src: "word.svg", alt: "" })),
    h("div", { class: "strap" }, h("i")));
}

const turn = (deg, zIndex, offset) => ({ transform: `perspective(700px) rotateX(${deg}deg)`, zIndex, offset });
// past upright the strap is behind the wallet: it changes sides while it is edge-on and cannot be seen
const OPENING = [turn(0, 0, 0), turn(-90, 0, 0.45), turn(-90, -1, 0.46), turn(-180, -1, 1)];
const CLOSING = [turn(-180, -1, 0), turn(-90, -1, 0.54), turn(-90, 0, 0.55), turn(0, 0, 1)];

// What the open wallet showed, remembered before the lock page takes its place. Hidden things are hidden already.
export function beforeClosing(root) {
  const shell = root.querySelector(".shell");
  if (still() || !shell) return null;
  settle();
  const list = shell.querySelector(".list"), pane = shell.querySelector(".pane"), pocket = shell.querySelector(".tabs");
  const copies = (els) => els.filter((x) => x?.offsetHeight).map((x) => ({ el: ghost(x), r: rectOf(x) }));
  const paper = pane?.offsetWidth ? ghost(pane) : null;
  if (paper) {
    paper.classList.replace("pane", "paper-copy");
    if (!pane.querySelector(".page-top")?.offsetHeight) paper.querySelector(".page-top")?.remove();
    if (paper.firstChild) paper.firstChild.style.marginTop = -pane.scrollTop + "px";
  }
  return {
    cards: list.offsetHeight ? snapshot(list).map((c) => ({ el: ghost(c.el, c.r), r: c.r })) : [],
    top: copies([shell.querySelector(".bar"), shell.querySelector(".views")]),
    pocket: copies([pocket, shell.querySelector(".selbar")]),
    paper,
  };
}

/* Locking: the cards go down into the pocket, the wallet comes back up, they settle into it and the strap comes over.
   from: nothing when the wallet was not open in full view. */
export function closeWallet(art, from) {
  if (still()) return;
  const wait = from ? 150 : 0;
  if (from) {
    const floor = from.pocket[0]?.r.top ?? innerHeight;
    const gone = (el, y, opts) => { lift(el); run(el, [{ transform: "none" }, { transform: `translateY(${y}px)` }], { duration: 210, easing: IN, ...opts }, () => el.remove()); };
    if (from.paper) gone(from.paper, innerHeight, { duration: 180 });
    for (const c of from.cards) gone(c.el, floor - c.r.top + 40);
    for (const c of from.top) gone(c.el, -c.r.bottom, { duration: 180 });
    for (const c of from.pocket) gone(c.el, innerHeight - c.r.top + 12, { duration: 170, delay: 110 });
    const page = art.closest(".entry"), inner = page.querySelector(".entry-in");
    page.style.overflow = "hidden";
    run(inner, [{ transform: `translateY(${innerHeight - rectOf(art).top}px)` }, { transform: "none" }], { duration: 340, delay: wait, easing: OUT }, () => { page.style.overflow = ""; });
  }
  art.querySelectorAll(".peek").forEach((p, i) => run(p, [{ transform: `translateY(${-4.7 + i * 0.7}em)` }, { transform: "none" }], { duration: 300, delay: wait * 2 + i * 30, easing: OUT }));
  run(art.querySelector(".strap"), CLOSING, { duration: 280, delay: wait * 2 + 150, easing: "ease-out" });
}

// The new wallet shuts for the first time: the strap comes over and the stud snaps. Done when it has.
export function shutWallet(art) {
  art.classList.remove("empty");
  if (still() || !art.offsetWidth) return Promise.resolve();
  // it lies a little higher than a strap that was only unclasped, and comes down on the way
  const up = (y, deg, zIndex, offset) => ({ transform: `translateY(${y}em) perspective(700px) rotateX(${deg}deg)`, zIndex, offset });
  run(art.querySelector(".strap"), [up(-2.6, -180, -1, 0), up(-1, -90, -1, 0.54), up(-1, -90, 0, 0.55), up(0, 0, 0, 1)], { duration: 260, easing: "ease-in" });
  run(art.querySelector(".strap i"), [{ scale: 1 }, { scale: 0.65, offset: 0.4 }, { scale: 1 }], { duration: 160, delay: 250, easing: "ease-out" });
  run(art, [{ translate: "0 0" }, { translate: "0 4px", offset: 0.4 }, { translate: "0 0" }], { duration: 180, delay: 250, easing: "ease-out" });
  return new Promise((ok) => setTimeout(ok, 420));
}

/* A wallet and the page around it, remembered before the next page takes their place. */
function copyOf(view, hide) {
  const page = view.cloneNode(true);
  page.classList.add("leaving", "over");
  for (const x of page.querySelectorAll(hide)) x.style.visibility = "hidden";
  return page;
}

/* The paper comes out of the wallet: the wallet goes to the edge of the table, the paper rises
   from its mouth to where it lies, and the wallet goes on out of sight. */
export function dealPaper(before, paper, under) {
  if (still() || !before) return;
  const page = lift(ghost(before.page, before.at));
  run(page, [{ transform: "none" }, { transform: `translateY(${innerHeight}px)` }], { duration: 240, easing: IN }, () => page.remove());
  const wallet = lift(ghost(before.art, before.from));
  wallet.classList.add("over");
  wallet.style.fontSize = before.em;
  const { from, front } = before, edge = innerHeight - (from.top + from.height) - 6;
  const at = (y, offset) => ({ transform: `translateY(${y}px)`, offset });
  run(wallet, [at(0, 0), at(edge, 0.36), at(edge, 0.66), at(edge + from.height + 40, 1)], { duration: 640, easing: "ease-in-out" }, () => wallet.remove());
  const r = rectOf(paper), mouth = innerHeight - front.height + 12, small = Math.min(1, (front.width - 24) / r.width);
  run(paper, [{ visibility: "hidden" }, { visibility: "hidden" }], { duration: 240 });
  paper.style.transformOrigin = "top center";
  run(paper, [{ transform: `translateY(${mouth - r.top}px) scale(${small})` }, { transform: "none" }], { duration: 400, delay: 240, easing: OUT });
  const main = paper.closest(".entry");
  const words = [...main.querySelectorAll("h1, .lead")], over = Math.max(0, ...words.map((el) => rectOf(el).bottom));
  for (const el of words) run(el, [{ transform: `translateY(${-over}px)` }, { transform: "none" }], { duration: 320, delay: 210, easing: OUT });
  for (const el of under) run(el, [{ transform: `translateY(${innerHeight - r.top}px)` }, { transform: "none" }], { duration: 380, delay: 270, easing: OUT });
  // what waits below the window must not give the page a scrollbar
  main.style.overflow = "hidden";
  run(main, [{}, {}], { duration: 660 }, () => { main.style.overflow = ""; });
}

// Written down: the paper leaves the table for good.
export function dropPaper(view) {
  if (still()) return;
  const page = lift(ghost(view, rectOf(view)));
  page.classList.add("leaving", "over", "paper-only");
  const paper = page.querySelector(".paper");
  run(paper, [{ transform: "none" }, { transform: `translateY(${innerHeight}px) rotate(9deg)` }], { duration: 420, easing: IN }, () => page.remove());
}

// A wrong passphrase: the strap holds, the wallet shakes its head once.
export function refuse(art) {
  if (still() || !art.isConnected) return;
  run(art, [0, -12, 10, -6, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 340, easing: "ease-in-out" });
  run(art.querySelector(".strap"), [{ translate: "0 0" }, { translate: "0 4px" }, { translate: "0 0" }], { duration: 240, easing: "ease-out" });
}

/* What stood on the lock page, remembered before the wallet page takes its place. */
export function beforeOpening(view) {
  const art = view.querySelector(".wallet");
  if (!art?.offsetWidth) return null; // a window so low that there is no wallet to open
  return { art: art.cloneNode(true), em: getComputedStyle(art).fontSize, from: rectOf(art), front: rectOf(art.querySelector(".wallet-front")), page: copyOf(view, ".wallet"), at: rectOf(view) };
}

/* The strap snaps open, the front goes down and is the pocket from then on, and the cards of the list
   come up out of it, one behind the other. The real page is already in place under all of it. */
export function openWallet(before, shell) {
  const list = shell?.querySelector(".list"), pocket = shell?.querySelector(".tabs");
  if (still() || !list || !before) return;
  settle();
  const to = pocket?.offsetHeight ? rectOf(pocket) : null;
  const floor = to ? to.top : innerHeight;
  const held = []; // what is set aside while things move
  const hold = (el, name, value) => { const was = el.style[name]; el.style[name] = value; held.push(() => { el.style[name] = was; }); };

  // the list scrolls; cards that start below it must not give it a scrollbar
  const pane = shell.querySelector(".pane");
  const cards = snapshot(list);
  for (const box of [list, pane]) if (box) {
    if (box.scrollHeight > box.clientHeight) hold(box, "scrollbarGutter", "stable");
    hold(box, "overflow", "hidden");
  }
  // an empty wallet has no cards yet: its welcome comes up in their place
  const bare = !cards.length; // it waits until the leather has passed
  if (bare) cards.push(...[...list.children].filter((el) => el.offsetHeight).map((el) => ({ el, r: rectOf(el) })));
  cards.forEach(({ el, r }, i) => run(el.closest(".row-box") || el, [{ transform: `translateY(${Math.max(0, floor - r.top) + 76}px)` }, { transform: "none" }], { duration: 330, delay: (bare ? 200 : 140) + Math.min(i * 14, 160), easing: OUT }));
  if (pane?.firstElementChild && pane.offsetWidth) run(pane.firstElementChild, [{ transform: `translateY(${innerHeight}px)` }, { transform: "none" }], { duration: 400, delay: 230, easing: OUT });
  // what stands above the list comes down from over the edge of the window
  const top = [shell.querySelector(".bar"), shell.querySelector(".views")].filter(Boolean);
  const drop = Math.max(0, ...top.map((el) => rectOf(el).bottom));
  for (const el of top) run(el, [{ transform: `translateY(${-drop}px)` }, { transform: "none" }], { duration: 340, delay: 90, easing: OUT });

  const wallet = lift(ghost(before.art, before.from));
  wallet.classList.add("opening", "over"); // above the header and the pocket of the real page
  wallet.style.fontSize = before.em;
  const { from, front } = before;
  const down = to ? to.top - front.top : innerHeight - from.top;
  const target = to || { left: front.left, top: innerHeight, width: front.width, height: front.height };
  const across = target.left + target.width / 2 - (front.left + front.width / 2); // in a wide window the pocket stands in the left column
  const move = { duration: 340, delay: 60, easing: OUT };
  // pieces of the flying wallet stay where they got to until the whole copy is taken away
  const piece = (el, frames, opts) => run(el, frames, { ...opts, endDelay: 1000 });

  // the title and the form are pushed out ahead of the leather
  const page = lift(ghost(before.page, before.at));
  run(page, [{ transform: "none" }, { transform: `translateY(${innerHeight}px)` }], { duration: 230, easing: IN }, () => page.remove());

  const skin = to && getComputedStyle(pocket), seam = to && getComputedStyle(pocket, "::before");
  for (const part of wallet.querySelectorAll(".wallet-front, .wallet-back")) {
    const isFront = part.classList.contains("wallet-front");
    const r = isFront ? front : { left: from.left, top: from.top + part.offsetTop, width: from.width, height: part.offsetHeight };
    const box = (b, round, boxShadow) => ({ left: `${b.left - from.left}px`, top: `${b.top - from.top}px`, width: `${b.width}px`, height: `${b.height}px`, borderRadius: round, boxShadow });
    const own = getComputedStyle(part);
    piece(part, [box(r, own.borderRadius, own.boxShadow), box(target, skin ? skin.borderRadius : "0px", skin && isFront ? skin.boxShadow : "none")], move);
  }
  // the seam of the front becomes the seam of the pocket, so nothing changes when the real one takes over
  if (seam) {
    const face = wallet.querySelector(".wallet-front"), own = getComputedStyle(face, "::before");
    const line = (c) => ({ top: c.top, right: c.right, bottom: c.bottom, left: c.left, borderRadius: c.borderRadius, borderWidth: c.borderTopWidth, opacity: c.opacity });
    piece(face, [line(own), line(seam)], { ...move, pseudoElement: "::before" });
  }
  // the words of the sections ride down on the leather itself, so they are there when it lands
  if (to) {
    const face = wallet.querySelector(".wallet-front"), words = pocket.cloneNode(true), own = getComputedStyle(pocket);
    words.classList.add("words");
    Object.assign(words.style, { width: to.width + "px", gridTemplateColumns: own.gridTemplateColumns, justifyContent: own.justifyContent });
    face.style.overflow = "hidden";
    face.append(words);
    piece(words, [{ transform: `translateY(${from.height}px)` }, { transform: "none" }], { duration: 200, delay: 70, easing: OUT }); // from under the lower edge
  }
  // the strap snaps open, the cards jump up, and both go in behind the leather as it goes down
  const strap = wallet.querySelector(".strap");
  piece(strap, OPENING, { duration: 150, easing: "ease-out" });
  piece(strap, [{ boxShadow: "none" }, { boxShadow: "none" }], { duration: 150, delay: 80 }); // thrown back, its shadow would show over the pocket
  const em = parseFloat(before.em), face = wallet.querySelector(".wallet-front").offsetTop;
  wallet.querySelectorAll(".peek").forEach((p, i) => {
    piece(p, [{ translate: "0 0" }, { translate: `0 ${-3.4 + i * 0.6}em`, offset: 0.45 }, { translate: "0 0" }], { duration: 220, easing: "ease-in-out" });
    // flat enough by the end to be wholly inside the pocket
    piece(p, [{ translate: "0 0" }, { translate: `${across}px ${down + face - p.offsetTop + em}px` }], { ...move, composite: "add" });
    piece(p, [{ height: "11em" }, { height: "4em" }], move);
  });
  piece(strap, [{ translate: "0 0" }, { translate: `${across}px ${down + em * 9.2}px` }], move);
  // the name and the pin go inside: nothing of the closed wallet may lie over the sections
  for (const x of wallet.querySelectorAll(".wallet-name, .pin")) piece(x, [{ transform: "none", clipPath: "inset(0 0 0 0)" }, { transform: "translateY(2em)", clipPath: "inset(0 0 100% 0)" }], { duration: 100, easing: IN });

  if (to) hold(pocket, "visibility", "hidden");

  // whoever presses something meanwhile gets the finished page at once
  const press = () => settle();
  addEventListener("pointerdown", press, true);
  addEventListener("keydown", press, true);
  run(wallet, [{}, {}], { duration: 420 }, () => {
    wallet.remove();
    held.pop()?.(); // the real pocket, in the same place and of the same leather
  });
  run(list, [{}, {}], { duration: 690 }, () => {
    removeEventListener("pointerdown", press, true);
    removeEventListener("keydown", press, true);
    for (const undo of held) undo();
  });
}
