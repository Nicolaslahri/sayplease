const m = document.getElementById("m"), send = (d) => chrome.runtime.sendMessage(d);
const el = (t, c, ...kids) => { const e = document.createElement(t); if (c) e.className = c; e.append(...kids.flat().filter(Boolean)); return e; };
const btn = (c, x, f) => { const b = el("button", c, x); b.type = "button"; b.onclick = f; return b; };
const PATHS = {
  mark: "M5.54 16.67L4.29 20.4L7.85 18.59A8.9 8.9 0 1 0 5.54 16.67ZM12.36 6.04A2.1 2.1 0 0 1 13.36 9.99L14.75 15.49L9.96 15.49L11.35 9.99A2.1 2.1 0 0 1 12.36 6.04Z",
  back: "M14.5 5.5 8 12l6.5 6.5",
  in: "M9.5 5.5 16 12l-6.5 6.5",
};
const icon = (n) => { const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", PATHS[n]); s.append(p); return s; };
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// from where it was to where it is now; the page is already right underneath
const slide = (e, dy, ms = 380) => { if (!still() && dy) e.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: ms, easing: "cubic-bezier(.22, 1, .36, 1)" }); };

// A card's colour comes from its words, so it is the same every time. Two neighbours never wear the same one.
const BOX = ["cobalt", "sun", "berry", "mint", "plum", "apricot", "teal", "rose", "tomato", "sky"];
const colour = (words, above) => { let n = 7; for (const c of words.toLowerCase()) n = (n * 31 + c.codePointAt(0)) >>> 0; const c = BOX[n % BOX.length]; return c === above ? BOX[(n + 1) % BOX.length] : c; };
// a long address breaks before a dot, an @ or a plus, not in the middle of a word
const soft = (text) => text.split(/(?=[.@+])/).flatMap((part, i) => (i ? [el("wbr"), part] : [part]));
const top = (title, text) => el("header", "top", icon("mark"), el("div", "", el("h1", "", title), text && el("p", "", soft(text))));
const pocket = (...kids) => el("div", "pocket", ...kids);
const name = (c) => { const i = el("img", c); i.src = "word.svg"; i.alt = "SayPlease"; return i; };
const named = () => name("name");
const show = (...parts) => { m.onkeydown = null; m.className = ""; m.replaceChildren(...parts.filter(Boolean)); };
const openWindow = (unlock) => async () => { await send({ do: "window", ...(unlock && { unlock: true }) }); window.close(); };
const open = () => btn("quiet", "Open SayPlease", openWindow());
const foot = () => pocket(el("div", "pair", open(), btn("quiet", "Make a password", make)));
// one thing to say: written on paper that stands in the pocket
const slip = (title, text) => el("div", "stage", el("div", "paper", el("h1", "", title), text && el("p", "", text)));
const told = (text) => show(el("div", "stage", el("div", "paper", el("p", "", text))), pocket(named()));

// the closed wallet of the unlock page
const wallet = () => {
  const w = el("div", "wallet", el("div", "wallet-back"), ["tomato", "sun", "sky", "berry"].map((s) => el("i", "peek s-" + s)),
    el("div", "wallet-front", el("i", "pin"), name("wallet-name")), el("div", "strap", el("i")));
  w.setAttribute("aria-hidden", "true");
  return w;
};

async function make() {
  const r = await send({ do: "generate" });
  if (!r?.ok) return told(r?.why || "That did not work. Try again.");
  const word = el("code", "", r.ok);
  const copy = btn("big", "Copy", async () => {
    try { await navigator.clipboard.writeText(r.ok); copy.textContent = "Copied"; }
    catch { getSelection().selectAllChildren(word); copy.textContent = "Press Ctrl+C"; }
  });
  const stage = el("div", "stage", el("div", "paper", word, el("p", "", "It is not saved yet. Put it in the page: SayPlease offers to save it when you send it.")));
  show(btn("back", [icon("back"), "Back"], start), el("h1", "", "A new password"), stage, pocket(copy));
  slide(stage, 60, 300); // the slip comes up out of the pocket
  copy.focus();
}

// A login that was just sent. Nothing here has the focus by itself: this opens on its own, and a stray key must not answer.
function offer(x) {
  const site = new URL(x.origin).host;
  const dots = el("div", "dots", Array.from({ length: 10 }, () => el("i")));
  const card = el("div", "card s-" + colour(site + (x.user || "")), el("b", "", soft(site)), x.user && el("span", "", soft(x.user)), dots);
  const head = top(x.changed ? "Change the password?" : "Save this login?"), stage = el("div", "stage", card);
  let answered = false;
  const save = async () => {
    if (answered) return;
    answered = true;
    const r = await send({ do: "save", id: x.id });
    if (!r?.ok || r.no) return told(r?.no ? r.why : "That offer is gone.");
    const was = card.getBoundingClientRect().top, mouth = hold.getBoundingClientRect().top;
    const h1 = head.querySelector("h1"); h1.className = "done";
    h1.replaceChildren(x.changed ? "Changed for " : "Saved for ", ...soft(site), ".");
    hold.replaceChildren(open());
    m.className = x.changed ? "offer in" : "offer saved";
    slide(hold, mouth - hold.getBoundingClientRect().top);
    // into the pocket, never starting on top of the heading (a long address takes a second line)
    const now = card.getBoundingClientRect().top;
    if (!x.changed) return slide(card, Math.max(was - now, head.getBoundingClientRect().bottom - now), 440);
    if (still()) return;
    // already in the pocket: it comes up a little, gets its new password, and goes back
    card.animate([{ transform: "none" }, { transform: "translateY(-16px)", offset: .3 }, { transform: "translateY(-16px)", offset: .75 }, { transform: "none" }], { duration: 560, easing: "ease-in-out" });
    [...dots.children].forEach((d, i) => d.animate([{ transform: "none" }, { transform: "translateY(-9px)", offset: .5 }, { transform: "translateY(9px)", offset: .5 }, { transform: "none" }], { duration: 180, delay: 130 + i * 18 }));
  };
  const hold = pocket(
    x.locked ? btn("big", "Unlock to save", openWindow(true)) : btn("big", x.changed ? "Change it" : "Save", save),
    el("div", "pair", btn("quiet", "Not now", async () => { await send({ do: "skip" }); start(); }),
      !x.locked && btn("quiet", "Never for this site", async () => { const r = await send({ do: "never", id: x.id }); r?.no ? told(r.why) : start(); })),
    named());
  show(head, stage, hold);
  m.className = x.changed ? "offer in" : "offer";
}

function logins(items, host) {
  const find = items.length > 6 && el("input", "find");
  const none = el("div", "stage none", el("div", "paper", el("p", "", "No login has that in it."))); none.hidden = true;
  let above;
  const list = el("ul", items.length === 1 ? "one" : find ? "many" : "", items.map((i) => {
    const who = i.user || (i.passkeys ? "Passkey" : "No user name");
    above = colour(i.user || i.name, above);
    const b = btn("card s-" + above, [el("b", "", soft(i.user || i.name)), el("span", "", i.user ? i.name : who), icon("in")], async () => {
      const r = await send({ do: "fill", item: i.id });
      r?.no ? told(r.why) : r?.ok ? window.close() : told("There is no field for it on this page.");
    });
    b.title = `${i.name}, ${who}`;
    return el("li", "", b);
  }));
  const shown = () => [...list.querySelectorAll("li:not([hidden]) button")];
  if (find) {
    find.type = "search"; find.placeholder = "Search"; find.setAttribute("aria-label", "Search these logins");
    find.oninput = () => { const q = find.value.trim().toLowerCase(); for (const li of list.children) li.hidden = !li.firstChild.title.toLowerCase().includes(q); list.hidden = !shown().length; none.hidden = !list.hidden; };
    find.onkeydown = (e) => { if (e.key === "Enter") shown()[0]?.click(); };
  }
  show(top(items.length === 1 ? "Fill in" : "Fill in which one?", host), find, none, list, foot());
  m.onkeydown = (e) => {
    const all = shown(), i = all.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !all.length) return;
    e.preventDefault(); (i + step < 0 && find ? find : all[Math.max(0, Math.min(all.length - 1, i + step))]).focus();
  };
  (find || shown()[0]).focus();
}

async function start() {
  const s = await send({ do: "start" }), host = s?.site ? new URL(s.site).host : "";
  if (!s?.up) return show(slip("SayPlease is not running", "Start it from your apps, then open this again."), pocket(named()));
  if (s.offer) return offer(s.offer);
  if (s.locked) { const go = btn("big", "Unlock", openWindow(true)); show(el("div", "locked", wallet(), el("h1", "", "SayPlease is locked"), host && el("p", "", "Unlock it to fill in " + host + "."), go)); return go.focus(); }
  if (!host) return show(slip("Nothing to fill in here", "SayPlease works on web pages."), foot());
  if (!s.items.length) return show(slip("No login for this site", `Sign in to ${host} once, and SayPlease offers to save it.`), foot());
  logins(s.items, host);
}
start();
