// Bringing logins over from Chrome or another wallet, and connecting Chrome.
import { call } from "./bridge.js";
import { h, fill, btn, icon, copyOpen, oops, plain, many } from "./dom.js";
import { stock } from "./brands.js";
import { run, still, rectOf, OUT } from "./fx.js";

const asThing = (row) => ({ kind: "login", name: row.name, sites: row.site ? ["https://" + row.site.split(/[ ,]/)[0]] : [] });

// A little of the wallet: the cards stand in it with their names showing, the leather in front of them.
const pocket = (cards, ...front) => h("div", { class: "haul" },
  h("ul", { class: "haul-cards", "aria-hidden": "true" }, cards.map((it) => stock(h("li", null, h("span", null, plain(it.name))), it))),
  h("div", { class: "haul-front" }, front));
// What is written appears once the cards have gone by: it is laid down, from the top.
const laid = (el, delay) => { if (!still()) run(el, [{ clipPath: "inset(0 -20px 100% -20px)" }, { clipPath: "inset(-20px -20px -20px -20px)" }], { delay, duration: 260, easing: OUT }); };

// onward: where "done" leads during the first setup.
export function importFlow(app, onward) {
  const box = h("div", { class: "import" });
  const frame = (cls, on) => {
    box.closest(".page, .entry-in")?.classList.toggle("has-actions", on);
    box.className = "import " + cls;
  };
  function intro(note) {
    frame("", false);
    fill(box,
      h("ol", { class: "steps sheet" },
        h("li", null, "In Chrome, open Passwords, then Settings.", copyLine("chrome://password-manager/settings")),
        h("li", null, "Press “Download file” and save it."),
        h("li", null, "Pick that file here. Files of other wallets work too.")),
      note && h("p", { class: "muted", role: "status" }, note),
      btn("Pick the file", { class: "primary", onclick: async () => {
        try { const r = await call("import_pick"); r ? choose(r) : intro("No file was picked."); } catch (e) { oops(e); }
      } }));
  }
  const STATE = { new: "New", same: "You have it", other: "Adds a second one, with another password" };
  let word = "login"; // cards, notes and keys can come along: then they are things
  function choose(r) {
    word = r.rows.every((x) => /^[^\s,]+\.[^\s,]+/.test(x.site)) ? "login" : "thing";
    const boxes = r.rows.map((row) => h("input", { type: "checkbox", checked: row.state !== "same" && !row.odd, onchange: () => count() }));
    const cards = r.rows.map((row, i) => stock(h("label", null, boxes[i],
      h("span", { class: "who" }, h("span", { class: "name", title: plain(row.name + ", " + row.site) }, plain(row.name), row.name.toLowerCase() !== row.site.toLowerCase() && h("span", null, " " + plain(row.site))), h("span", { class: "sub" }, plain(row.user || "No user name")),
        row.state !== "new" && h("span", { class: "sub state " + row.state }, STATE[row.state] || ""), row.odd && h("span", { class: "sub state odd" }, "Looks like the address of another site"))), asThing(row)));
    const go = btn("Add", { class: "primary", onclick: async () => {
      go.disabled = true;
      try {
        const picked = r.rows.map((row, i) => ({ row, i })).filter((x) => boxes[x.i].checked);
        const done = await call("import_go", { pick: picked.map((x) => x.row.i) });
        await app.reload();
        // Where every ticked card lies now: from there it goes into the pocket.
        result(done, picked.map((x) => ({ it: asThing(x.row), from: rectOf(cards[x.i]) })));
      } catch (e) { go.disabled = false; oops(e); }
    } });
    const all = btn("Tick all", { class: "link", onclick: () => { const on = !boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = on; }); count(); } });
    function count() {
      const n = boxes.filter((b) => b.checked).length;
      go.lastChild.textContent = n ? "Add " + many(n, word) : "Nothing ticked";
      go.disabled = !n;
      all.lastChild.textContent = n === boxes.length ? "Untick all" : "Tick all";
    }
    const left = Object.entries(r.left || {});
    const title = h("h2", { tabindex: "-1" }, `${many(r.rows.length, word)} from ${plain(r.source)}`);
    frame("choosing", true);
    fill(box,
      h("div", { class: "line spread" }, title, all),
      h("ul", { class: "picks found" }, cards.map((c) => h("li", null, c))),
      left.length > 0 && h("p", { class: "muted small" }, "Left out: ", left.map(([why, n]) => `${n} ${plain(why)}`).join(", "), "."),
      h("div", { class: "actions" }, h("div", { class: "actions-in line end" }, btn("Cancel", { onclick: () => intro() }), go)));
    count();
    title.focus({ preventScroll: true });
  }
  function result(done, added) {
    const title = h("h2", { tabindex: "-1", class: "big" }, "Added " + many(done.added, word) + ".");
    const front = h("span", { class: "haul-mark" }, icon("sayplease"));
    const haul = pocket(added.slice(0, 4).map((x) => x.it), front);
    // The way on stands on the leather, in the same place whatever was chosen about the file.
    const onwards = () => {
      const go = btn(onward ? "Go on" : "See my logins", { class: "primary", onclick: () => (onward ? onward() : app.go({ page: "list" })) });
      front.replaceWith(go);
      go.scrollIntoView({ block: "nearest" }); // in a low window the leather may still be below the edge
    };
    const focus = () => queueMicrotask(() => title.focus({ preventScroll: true }));
    const said = h("div", { class: "said" }, title);
    frame("added", true);
    fill(box, said, haul);
    if (!done.file) {
      said.append(h("p", { class: "sheet notice" }, "The file stays where it is, because programs may still need it. Helpers can ask for a key only after you switch that on for it."));
      onwards();
    } else {
      const rest = h("div", { class: "sheet notice" });
      const settled = (text) => { fill(rest, h("p", null, text)); onwards(); focus(); };
      fill(rest,
        h("p", null, "One thing left. Anyone on this computer can still read the file you picked:"),
        h("p", { class: "path mono" }, plain(done.file)),
        h("div", { class: "line" },
          btn("Delete the file", { class: "primary", onclick: async () => {
            try { await call("import_delete"); settled("The file is deleted. Your logins are only in your wallet now."); } catch (e) { oops(e); }
          } }, "trash"),
          btn("Keep it", { onclick: () => settled("Kept. Delete it yourself when you are done.") })));
      said.append(rest);
    }
    focus();
    box.closest(".pane, .entry")?.scrollTo(0, 0);
    if (still()) return;
    laid(said, 240);
    // All set off together: so they keep their order and never pass through each other.
    [...haul.firstChild.children].forEach((card, i) => {
      const to = rectOf(card), from = added[i].from;
      run(card, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, width: from.width + "px" }, { transform: "none", width: to.width + "px" }], { duration: 440, easing: OUT });
    });
  }
  intro();
  return box;
}

const copyLine = (text) => { const code = h("code", null, plain(text)); return h("div", { class: "copy-text" }, code, copyOpen(code, text, "Copy " + text)); };

export async function chromeSteps(onward, done) {
  let r = await call("chrome_setup"), was = null;
  const box = h("div", { class: "import" });
  const name = () => { const t = box.parentElement?.querySelector("h1"); if (t) t.textContent = r.connected ? "Chrome is connected" : "Connect Chrome"; };
  const draw = () => {
    if (was === r.connected) return;
    const waited = was === false;
    was = r.connected;
    name();
    if (r.connected) {
      const haul = pocket([{ kind: "login", name: "Chrome", sites: [] }], h("span", { class: "haul-mark" }, icon("check")));
      box.className = "import linked";
      fill(box, haul, h("p", { class: "sheet notice", role: "status" }, "Open any page with a login: SayPlease fills it in. New logins are offered for saving."),
        btn(onward ? "Go on" : "Done", { class: "primary", onclick: onward || done }));
      // The moment itself: the card for Chrome comes up out of the wallet, from behind the leather.
      if (waited && !still()) run(haul.firstChild.firstChild, [{ transform: "translateY(46px)" }, { transform: "none" }], { duration: 520 });
      return;
    }
    fill(box, h("ol", { class: "steps sheet" },
      h("li", null, "Open this address in Chrome:", copyLine("chrome://extensions")),
      h("li", null, "Turn on “Developer mode”, top right."),
      h("li", null, "Press “Load unpacked” and pick this folder:", copyLine(r.folder), btn("Open the folder", { class: "small-btn outline under-path", onclick: () => call("open_folder").catch(oops) }))),
    h("p", { class: "status", role: "status" }, "Waiting for Chrome. This page notices it by itself."),
    onward && btn("Later", { class: "quiet", onclick: onward }));
  };
  requestAnimationFrame(name);
  draw();
  let seen = false;
  const timer = setInterval(async () => {
    if (!box.isConnected) { if (seen) clearInterval(timer); return; }
    seen = true;
    try { r = await call("chrome_setup"); draw(); } catch { clearInterval(timer); }
  }, 2000);
  return box;
}
