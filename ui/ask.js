// The question. Seen most often, so it says exactly what will happen and cannot be answered by accident.
import { call } from "./bridge.js";
import { h, fill, btn, icon, plain, oops, toast, hideAll } from "./dom.js";
import { stock, deal } from "./brands.js";
import { walletArt } from "./fx-wallet.js";
import { linkAsk } from "./ask-link.js";
import * as fx from "./fx.js";

const ARM = 700;
let current = null;

// The helper speaks, so its question stands in a speech bubble. The words are ours; it only gives its name.
const SAY = {
  sign_in: "May I sign in here?",
  new_password: "May I make a new password here?",
  save_passkey: "May I save a passkey here?",
  use_passkey: "May I use your passkey here?",
  run: "May I run this with your key?",
};
const PROMISE = {
  sign_in: "SayPlease fills it in. The helper never sees your password.",
  new_password: "SayPlease makes it and keeps it. The helper never sees it.",
  save_passkey: "SayPlease keeps the passkey for this site.",
  use_passkey: "SayPlease signs you in with the passkey.",
};

// The host is shown large; the rest of the address stays readable beside it.
function address(site) {
  const s = plain(site);
  const [, scheme = "", host = "", rest = ""] = s.match(/^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)(.*)$/is) || [];
  const big = h("strong", null, host.split(/(?=[.\-:])/).map((p) => [h("wbr"), p]));
  big.style.setProperty("--n", host.length); // a longer name is written smaller, so it stays on one line
  return h("p", { class: "address", id: "q-site" }, scheme && h("span", { class: "dim" }, scheme), h("wbr"), big, rest && rest !== "/" && h("span", { class: "dim" }, rest));
}
const pageLine = (q) => q.page && q.page !== q.site && h("p", { class: "pageurl", title: plain(q.page) }, "Page: " + plain(q.page));

// The bubble and who speaks. The same frame while locked and after, so nothing moves when the wallet opens.
// carded: the key's name stands on its card instead. While locked there is no name, so the bubble is the same.
export function frame(q, { under = [], carded = false } = {}) {
  const link = linkAsk(q);
  const title = h("h1", { id: "q-title", tabindex: "-1" }, link ? link.say : q.title ? plain(q.title) + "?" : SAY[q.kind] || SAY.sign_in);
  const body = h("div", { class: "ask-body" }, title,
    q.site && [address(q.site), pageLine(q)],
    link?.why && h("p", { class: "why" }, "Why: ", link.why),
    link?.facts.map(([label, value]) => h("p", { class: "pageurl whole" }, plain(label), ": ", plain(value))),
    q.command && [q.name && !carded && h("p", { class: "pageurl whole" }, "Key: " + plain(q.name)), q.page && h("p", { class: "pageurl whole" }, plain(q.page)),
      h("pre", { class: "command" }, plain(q.command).split(/(?<=[^/:][/])(?![/])/).map((p) => [p, h("wbr")]))]); // an address breaks after a slash, not inside a word
  const speaker = h("p", { class: "speaker", id: "q-who" }, h("strong", null, link ? link.app : plain(q.who)), link?.host && h("span", null, " ", link.host), q.program && h("span", null, " program: ", plain(q.program)));
  // the code to compare with the app's window stands alone, under who asks
  const code = link?.code && h("p", { class: "paircode" }, h("span", { class: "sr" }, "Code: "), link.code);
  return { title, body, link, el: h("div", { class: link ? "ask-in from-app" : "ask-in" },
    h("div", { class: "brand" }, h("img", { src: "logo.svg", alt: "SayPlease" })),
    h("div", { class: "bubble" }, body), speaker, code, under) };
}

export function closeQuestion(gone) {
  if (!current) return;
  const { off, before } = current;
  current = null;
  off();
  fill(document.getElementById("over"));
  document.getElementById("root").inert = false;
  if (gone) toast("The question is no longer waiting.");
  if (before?.isConnected) before.focus();
}

// The answered question leaves as a lifeless copy, so the next one can stand here at once. way: the card is drawn "out"
// of the pocket to the one who asked, goes "in", shows itself and comes "back", or is handed back "aside". When the window was opened for this question only, the pocket then
// becomes the closed wallet of the last page: the copy ends as that page, and app.js puts the real one underneath.
function handOver(el, way, said) {
  if (fx.still()) return 0;
  fx.settle();
  const last = !document.querySelector("#root .shell");
  const foot = el.querySelector(".ask-foot"), stand = el.querySelector(".stand");
  const card = stand.querySelector(".offer:has(:checked)") || stand.querySelector(".offer:not(.gap)");
  const lip = foot.getBoundingClientRect(), at = card?.getBoundingClientRect(), shelf = stand.getBoundingClientRect(), scrolled = stand.scrollTop;
  const copy = (x, r) => {
    const g = fx.ghost(x, r);
    for (const i of g.querySelectorAll("input")) i.removeAttribute("name"); // a second radio group of the same name would uncheck the real one
    return g;
  };
  // the pocket keeps the look it had when it was pressed: awake and sewn, not sewing again
  const stitched = (g) => { for (const f of [g, ...g.querySelectorAll(".ask-foot")]) f.classList.remove("arming"); for (const s of g.querySelectorAll(".sewn")) s.style.clipPath = "none"; for (const b of g.querySelectorAll(".ask-foot .btn")) b.setAttribute("aria-disabled", "false"); return g; };
  const old = stitched(copy(el, el.getBoundingClientRect()));
  old.querySelector(".stand").style.visibility = "hidden";
  if (last) old.querySelector(".ask-foot").style.visibility = "hidden";
  // everything above the lip of the pocket; what goes below it is behind the leather
  const mouth = h("div", { class: "mouth" });
  mouth.style.clipPath = `inset(0 0 ${innerHeight - lip.top}px 0)`;
  const rest = copy(stand, shelf);
  if (card) rest.querySelectorAll(".offer")[[...stand.querySelectorAll(".offer")].indexOf(card)].style.visibility = "hidden";
  const one = card && copy(card, at);
  if (one) { one.style.height = Math.max(at.height, at.width * .5) + "px"; mouth.append(rest, card.matches("label") ? h("div", { class: "choices" }, one) : one); } // a choice keeps its looks only among choices // the whole card, most of it still in the pocket
  const art = walletArt(), words = [h("h1", null, said), h("p", { class: "muted" }, "You can close this window.")];
  const page = last && h("main", { class: "center" }, h("div", { class: "gone" }, art, words));
  const pocket = last && stitched(copy(foot, lip));
  const stage = h("div", { class: "said-stage" + (last ? " whole" : "") }, page, old, mouth, pocket);
  fx.lift(stage);
  rest.scrollTop = scrolled;
  const MORE = way === "back" ? 300 : 0, WAIT = 600 + MORE; // out and back again takes longer
  const move = (x, frames, delay, duration, easing = fx.OUT) => x.animate(frames, { delay, duration, easing, fill: "both" });
  const swing = "cubic-bezier(.45, 0, .55, 1)", down = `translateY(${at ? lip.top - at.top + 24 : 0}px)`;
  if (one && way === "out") move(one, [{ transform: "none" }, { transform: `translateY(${-at.top - parseFloat(one.style.height) - 40}px) rotate(-4deg)` }], 0, 400, swing);
  if (one && way === "in") move(one, [{ transform: "none" }, { transform: down }], 0, 180, fx.IN);
  if (one && way === "aside") move(one, [{ transform: "none" }, { transform: `translateX(${innerWidth - at.left + 40}px) rotate(3deg)` }], 0, 260, fx.IN);
  if (one && way === "back") { // held up to what was asked, then it goes home
    const up = Math.max(48, at.top - (el.querySelector(".paircode") || el.querySelector(".speaker")).getBoundingClientRect().bottom + 16);
    move(one, [{ transform: "none", easing: swing }, { transform: `translateY(${-up}px) rotate(-2deg)`, offset: .46, easing: swing }, { transform: `translateY(${-up}px) rotate(-2deg)`, offset: .6, easing: fx.IN }, { transform: down }], 0, 470, "linear");
  }
  if (last) {
    // the other cards go down into the pocket, the question goes up and away, the pocket closes into the wallet
    move(rest, [{ transform: "none" }, { transform: `translateY(${lip.top - shelf.top + 24}px)` }], MORE, 170, fx.IN); // in before the pocket moves
    move(old, [{ transform: "none" }, { transform: `translateY(${-shelf.top - 40}px)` }], 90 + MORE, 200, fx.IN);
    const front = art.querySelector(".wallet-front").getBoundingClientRect(), whole = art.getBoundingClientRect();
    const box = (r) => ({ left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    for (const x of pocket.querySelectorAll(":scope > :not(.sewn)")) move(x, [{ transform: "none" }, { transform: `translateY(${lip.height}px)` }], 40 + MORE, 150, fx.IN);
    move(pocket, [box(lip), { ...box(front), borderRadius: getComputedStyle(art.querySelector(".wallet-front")).borderRadius, boxShadow: [".wallet-front", ".wallet-back"].map((x) => getComputedStyle(art.querySelector(x)).boxShadow).filter((x) => x !== "none").join(", ") }], 110 + MORE, 160);
    // the wallet takes the pocket's place; its back and cards rise out of the front, then the strap comes over them
    move(pocket.querySelector(".sewn"), [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 0 100%)" }], 40 + MORE, 180); // the white thread is drawn out again
    const THERE = 270 + MORE;
    pocket.animate([{ visibility: "visible" }, { visibility: "hidden" }], { delay: THERE, duration: 1, fill: "forwards" });
    art.animate([{ visibility: "hidden" }, { visibility: "hidden" }], { duration: THERE });
    move(art, [{ clipPath: `inset(${front.top - whole.top}px -40px -40px -40px)` }, { clipPath: "inset(-40px -40px -40px -40px)" }], THERE, 170);
    const back = art.querySelector(".wallet-back");
    move(back, [{ clipPath: `inset(${front.top - back.getBoundingClientRect().top + 24}px -40px -40px -40px)` }, { clipPath: "inset(-40px -40px -40px -40px)" }], THERE, 170); // not in the round corners of the front
    art.querySelectorAll(".peek").forEach((p, i) => move(p, [{ transform: `translateY(${whole.height - p.offsetHeight - p.offsetTop}px)` }, { transform: "none" }], THERE + i * 12, 170));
    const turn = (deg, zIndex, offset) => ({ transform: `perspective(700px) rotateX(${deg}deg)`, zIndex, offset }); // behind the wallet until it is edge-on
    move(art.querySelector(".strap"), [turn(-180, -1, 0), turn(-90, -1, .5), turn(-90, 0, .51), turn(0, 0, 1)], THERE + 40, 180, "ease-out");
    words.forEach((w, i) => move(w, [{ transform: "translateY(20px)", clipPath: "inset(0 0 100% 0)" }, { transform: "none", clipPath: "inset(-6px)" }], 270 + MORE + i * 40, 200));
  } else {
    move(old, [{ transform: "none" }, { transform: "translateY(101%)" }], 260 + MORE, 300, fx.IN);
    move(rest, [{ transform: "none" }, { transform: `translateY(${innerHeight}px)` }], 260 + MORE, 300, fx.IN);
    mouth.animate([{ clipPath: mouth.style.clipPath }, { clipPath: "inset(0 0 0 0)", offset: .01 }, { clipPath: "inset(0 0 0 0)" }], { delay: way === "out" ? 260 : 270 + MORE, duration: 300, fill: "forwards" });
    if (one && (way === "in" || way === "back")) one.animate([{ visibility: "hidden" }, { visibility: "hidden" }], { delay: 260 + MORE, duration: 300, fill: "forwards" });
  }
  // stays a little longer than app.js waits, so its page is there when this one leaves; something else starting clears it
  fx.run(stage, [{ opacity: 1 }, { opacity: 1 }], { duration: last ? WAIT + 220 : WAIT }, () => stage.remove());
  return WAIT;
}

export function showQuestion(q, done, { calm = false } = {}) {
  if (current?.id === q.id) return;
  const before = current ? current.before : document.activeElement;
  closeQuestion();
  hideAll();
  fx.settle();

  const choices = q.choices?.length ? q.choices : null;
  let pick = choices?.[0].id;
  // The card or cards the helper wants, standing halfway out of the pocket.
  const paint = (el, it) => stock(el, { id: it.id, name: it.name, sites: q.site ? [q.site] : [], kind: q.kind === "run" ? "key" : "login" });
  const link = linkAsk(q), name = q.name || link?.name, user = q.user || link?.user;
  const words = (name, user, long = String(name ?? "").length > 26) => h("span", { class: "who" }, h("strong", { class: long ? "long" : null, title: long ? plain(name) : null }, plain(name)), user && h("span", null, plain(user).split(/(?=@)/).map((p, i) => [i > 0 && h("wbr"), p]))); // a long address breaks before the @
  const kind = () => icon(q.kind === "run" || q.kind === "give" ? "key" : q.kind.includes("passkey") ? "passkey" : "login", "kind");
  // logins of one site would all wear its colour: neighbours get their own, the wallet's colours stay
  if (choices) deal(choices.map((c) => ({ id: c.id, name: c.name, sites: q.site ? [q.site] : [], kind: "login" })), true, 5);
  const cards = choices
    ? h("fieldset", { class: "choices" }, h("legend", { class: "sr" }, "Which login?"),
      choices.map((c, i) => paint(h("label", { class: "offer" }, h("input", { type: "radio", name: "pick", checked: i === 0, onchange: () => { pick = c.id; settle(); } }), words(c.name, c.user)), c)))
    : link?.missing ? h("div", { class: "offer gap" }, words(name, link.missing[0].toUpperCase() + link.missing.slice(1))) // nothing in the wallet fits: an empty place
    : name && paint(h("div", { class: q.kind === "run" ? "offer key" : "offer" }, words(name, user), kind()), { name }); // no id: the question's number must not pick the colour
  const stand = h("div", { class: choices?.length > 3 ? "stand lots" : "stand" }, cards);
  // The chosen card is drawn up further: the others make room, each from where it stood.
  function settle() {
    const all = [...stand.querySelectorAll(".offer")];
    const was = all.map((c) => c.getBoundingClientRect().top);
    for (const c of all) c.classList.toggle("chosen", c.firstChild.checked);
    if (choices.length > 3) stand.querySelector(".chosen").scrollIntoView({ block: "nearest" }); // its name is read in full
    if (!fx.still()) all.forEach((c, i) => c.animate([{ transform: `translateY(${was[i] - c.getBoundingClientRect().top}px)` }, { transform: "none" }], { duration: 320, easing: fx.SPRING }));
  }
  if (choices) stand.querySelector(".offer").classList.add("chosen");

  const { title, body, el: inner } = frame(q, {
    carded: !!cards,
    under: q.warn && h("p", { class: "warn", role: "alert" }, icon("warn"), h("span", null, plain(q.warn))),
  });

  // Everything that scrolls has to be seen to its end before Allow is there: the paper, and a long row of logins.
  const parts = choices?.length > 3 ? [body, stand] : [body], seen = new Set();
  const under = (x) => x.scrollHeight - x.clientHeight - x.scrollTop;
  let readyAt = Infinity, sawEnd = false, tabbed = false, sent = false, timer = 0, downAt = 0;
  const armed = () => performance.now() >= readyAt && !sent;
  const more = btn(q.command ? "Read to the end to allow" : "Show the rest", { class: "more wide", hidden: true, onclick: () => { const x = parts.find((p) => !seen.has(p)) || body; x.scrollBy({ top: x.clientHeight * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } });

  const answer = async (allow, always) => {
    if (!armed() || (allow && !sawEnd)) return;
    sent = true;
    state();
    try {
      await call("answer", { id: q.id, allow, always, ...(choices && { pick }) });
      const said = allow ? (always ? `Allowed. ${link ? link.said : plain(q.who) + " will not ask here again."}` : "Allowed.") : "You said no.";
      const wait = handOver(el, (link?.way || ["out", "in"])[allow ? 0 : 1], said);
      closeQuestion();
      done(said, wait);
    } catch (e) { sent = false; state(); oops(e); }
  };
  const choice = (label, cls, allow, always = false) => {
    const b = btn(label, { class: cls + " wide", "aria-disabled": "true",
      onpointerdown: () => { downAt = performance.now(); },
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && (e.repeat || !tabbed || !armed())) e.preventDefault(); },
      onkeyup: (e) => { if (e.key === " " && (!tabbed || !armed())) e.preventDefault(); },
      onclick: (e) => {
        if (e.detail ? downAt < readyAt : !tabbed) return; // pressed before the buttons woke up, or never moved to
        answer(allow, always);
      } });
    if (allow) b.dataset.allow = "1";
    return b;
  };
  const allow = choice("Allow", "primary", true);
  const ever = (q.kind === "sign_in" || link) && q.always === true && choice(link?.ever || "Always for this login", "", true, true);
  const no = choice("No", "quiet", false);
  // What "always" opens is said in full: which program, and where else it counts.
  const meaning = link ? (ever || link.promise) && h("p", { class: "meaning", id: "q-always" }, ever ? link.always : link.promise)
    : ever ? h("p", { class: "meaning", id: "q-always" },
    "Always: ", q.helper ? h("strong", null, plain(q.helper)) : "this helper", " signs in here without asking. ",
    q.others > 0 && `It can also use the ${q.others === 1 ? "other login" : q.others + " other logins"} you set to Always. `, "You get a message each time and can take it back.")
    : PROMISE[q.kind] && h("p", { class: "meaning" }, PROMISE[q.kind]);
  if (ever) ever.setAttribute("aria-describedby", "q-always");
  // the stitching at the lip is sewn while the buttons wake up
  const must = link?.must && h("p", { class: "must", id: "q-must" }, link.must);
  const foot = h("div", { class: "ask-foot" }, h("i", { class: "sewn", "aria-hidden": "true" }), must, more, allow, h("div", { class: "pair" }, ever, no), meaning);

  function state() {
    const awake = performance.now() >= readyAt && !sent;
    for (const b of [allow, ever, no]) if (b) b.setAttribute("aria-disabled", String(!awake || (!!b.dataset.allow && !sawEnd)));
    more.hidden = sawEnd;
    allow.hidden = !sawEnd;
  }
  function measure() {
    for (const x of parts) if (under(x) <= 4) seen.add(x);
    sawEnd = parts.every((x) => seen.has(x));
    body.classList.toggle("above", body.scrollTop > 2);
    body.classList.toggle("below", under(body) > 4);
    state();
  }
  // What the answer gives away for good has to be in sight: the moment only starts when it is, and starts again when it was not.
  const inSight = () => { if (!must) return true; const r = must.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
  const watch = () => { if (!inSight()) { clearTimeout(timer); readyAt = Infinity; state(); } else if (readyAt === Infinity) arm(); };
  // The buttons wake up after a moment, again every time the window comes to the front.
  function arm() {
    clearTimeout(timer);
    tabbed = false;
    if (!inSight()) { readyAt = Infinity; foot.classList.remove("arming"); return state(); }
    readyAt = performance.now() + ARM;
    foot.classList.remove("arming"); void foot.offsetWidth; foot.classList.add("arming");
    state();
    timer = setTimeout(state, ARM + 10);
  }
  inner.append(stand, foot);
  const el = h("section", { class: calm ? "ask calm" : "ask", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "q-who q-title q-site", "aria-describedby": must ? "q-must" : null }, inner);
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    tabbed = true;
    const long = body.scrollHeight - body.clientHeight > 4;
    if (long) body.tabIndex = -1; else body.removeAttribute("tabindex");
    const all = [...(long ? [body] : []), ...el.querySelectorAll("input:checked, button:not([hidden])")];
    const i = all.indexOf(document.activeElement.matches("input") ? el.querySelector("input:checked") : document.activeElement);
    e.preventDefault();
    all[i < 0 ? (e.shiftKey ? all.length - 1 : long ? 1 : 0) : (i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
  });
  for (const x of parts) x.addEventListener("scroll", measure);
  const sizes = new ResizeObserver(() => { for (const x of parts) if (under(x) > 4) seen.delete(x); measure(); });
  window.addEventListener("focus", arm);
  if (must) window.addEventListener("resize", watch);

  document.getElementById("root").inert = true;
  fill(document.getElementById("over"), el);
  current = { id: q.id, before, off: () => { clearTimeout(timer); sizes.disconnect(); window.removeEventListener("focus", arm); window.removeEventListener("resize", watch); } };
  title.focus({ preventScroll: true });
  if (!fx.still()) for (const c of stand.querySelectorAll(".offer")) c.animate([{ transform: link?.comes === "aside" ? `translateX(${innerWidth}px)` : "translateY(90px)" }, { transform: "none" }], { duration: 420, easing: link?.comes === "aside" ? fx.OUT : fx.SPRING });
  const mine = current;
  document.fonts.ready.then(() => { if (current === mine) for (const x of parts) sizes.observe(x); });
  arm();
}
