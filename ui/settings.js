// Settings, changing the passphrase, a new recovery key.
import { call } from "./bridge.js";
import { h, fill, icon, btn, toggle, choices, copyText, oops, toast, ago, later, plain } from "./dom.js";
import { confirmLine } from "./item.js";
import { strength, meter, secretInput, keyPaper } from "./entry.js";
import { shell } from "./page.js";
import { run, still, OUT } from "./fx.js";

// A list where every line can be taken out. Focus stays in the list. The line closes like a drawer and the others follow.
export function outList(cls, rows, empty, word = "Remove") {
  const ul = h("ul", { class: "outlist " + cls });
  const none = () => h("li", { class: "muted small none" }, empty);
  const left = () => [...ul.children].filter((x) => !x.inert);
  fill(ul, rows.length ? rows.map(({ name, sub, mark, take, done }) => {
    const out = btn(word, { class: "quiet small-btn", "aria-label": `${word}: ${name}`, onclick: async () => {
      try {
        await take();
        const at = left().indexOf(li), others = left().filter((x) => x !== li), next = others[at] || others[at - 1];
        li.inert = true;
        const gone = () => { li.remove(); if (!ul.children.length) fill(ul, none()); };
        if (still()) gone();
        else run(li, [{ height: li.offsetHeight + "px" }, { height: "0px", minHeight: 0, paddingBlock: 0, marginTop: ul.classList.contains("slips") ? "-10px" : 0, borderWidth: 0 }], { duration: 280, easing: OUT }, gone);
        (next?.querySelector("button") || ul.closest(".sublist").querySelector("h3")).focus();
        toast(done);
      } catch (e) { oops(e); }
    } });
    const li = h("li", null, mark, h("span", { class: "who" }, h("span", { class: "name" }, name), sub && h("span", { class: "sub" }, sub)), out);
    return li;
  }) : none());
  return ul;
}

// Somebody who may ask has a round of leather for a face.
export const seal = (name) => h("span", { class: "seal", "aria-hidden": "true" }, (Array.from(plain(name).trim())[0] || "?").toUpperCase());

// Switching it on asks for the passphrase right there; the switch goes back when that is given up.
function stayRow(on, staying) {
  const row = toggle("Stay open on this computer", on, async (want, el) => {
    if (want) return ask();
    if (!form.hidden) return close();
    try { await call("stay", { on: false }); staying(false); } catch (e) { el.checked = true; oops(e); }
  }, [h("span", null, "You type your passphrase once. Then SayPlease opens together with your computer."),
    h("span", null, "Anyone who can use your computer while you are signed in can then open your wallet.")]);
  row.classList.add("stay");
  const input = row.querySelector("input"), pass = secretInput({ id: "stay-pass" }), error = h("p", { class: "error", role: "alert" });
  const close = () => { form.hidden = true; pass.input.value = error.textContent = ""; pass.show(false); };
  const cancel = () => { close(); input.checked = false; input.focus(); };
  const form = h("form", { class: "stay-ask", hidden: true, onkeydown: (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); } }, onsubmit: async (e) => {
    e.preventDefault();
    if (!pass.input.value) { error.textContent = "Type your passphrase first."; return pass.input.focus(); }
    try { await call("stay", { on: true, p: pass.input.value }); close(); input.checked = true; input.focus(); staying(true); }
    catch (err) { error.textContent = err.why || "That did not work."; pass.input.select(); pass.input.focus(); }
  } }, h("label", { for: "stay-pass" }, "Your passphrase"), pass.el, error,
    h("div", { class: "line end" }, btn("Cancel", { onclick: cancel }), btn("Switch on", { type: "submit", class: "primary" })));
  const ask = () => { form.hidden = false; pass.input.focus(); };
  return h("div", null, row, form);
}

export async function settings(app) {
  const [s, st, trusted] = await Promise.all([call("settings"), call("status"), call("helpers")]);
  const set = async (part, undo) => { try { await call("set", part); } catch (e) { undo(); oops(e); } };
  const pick = (label, key, options) => {
    let now = s[key];
    const list = options.some(([v]) => v === now) ? options : [...options, [now, String(now)]];
    const el = choices(label, list, now, (v) => set({ [key]: v }, () => { el.querySelectorAll("input")[list.findIndex(([x]) => x === now)].checked = true; v = now; }).then(() => { now = v; }));
    return el;
  };
  const sw = (label, key, hint) => toggle(label, s[key], (on, el) => set({ [key]: on }, () => { el.checked = !on; }), hint);
  const link = (ic, label, hint, fn) => h("button", { type: "button", class: "step", onclick: fn }, icon(ic), h("span", null, h("strong", null, label), hint && h("small", null, hint)), icon("next"));
  // Each group lies on its own sheet, with its name above it.
  const group = (title, rows, ...more) => h("section", null, h("h2", null, title), h("div", { class: "group-box" }, rows), more);

  const backupNote = h("small", null, st.backup ? "Last one: " + later(ago(st.backup)) : "No backup yet");
  const backup = h("button", { type: "button", class: "step", onclick: async () => {
    try { const r = await call("backup"); if (r) fill(backupNote, "Saved just now as ", h("span", { class: "mono" }, plain(r.path).split(/(?<=[/_])/).map((p) => [p, h("wbr")]))); } catch (e) { oops(e); }
  } }, icon("save"), h("span", null, h("strong", null, "Back up now"), backupNote));

  const idle = h("div", { class: "answers" }, pick("Lock when not used for", "autolock_min", [[5, "5 min"], [15, "15 min"], [60, "1 hour"], [240, "4 hours"], [0, "Never"]]));
  const sleep = sw("Lock when the computer sleeps", "lock_on_sleep");
  const staying = (on) => { idle.hidden = sleep.hidden = on; };               // while it stays open, neither counts
  staying(s.stay);

  const page = shell(app, "Settings",
    group("Locking", [
      s.stay_possible && stayRow(s.stay, staying),
      idle,
      h("div", { class: "answers" }, pick("Clear a copied password after", "clip_s", [[10, "10 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [0, "Never"]])),
      sleep]),
    group("Helpers", [
      sw("Helpers may ask to sign in", "helpers_on", "You say yes, unless you chose “Always”."),
      link("link", "Linked apps", "Apps on other computers that may ask", () => app.go({ page: "links" }))],
      h("div", { class: "sublist" }, h("h3", { tabindex: "-1" }, "Helpers you trust"),
        trusted.items.length > 0 && h("p", { class: "muted small" }, "They sign in without asking, only at logins where you allowed that."),
        outList("slips", trusted.items.map((t) => ({ name: plain(t.name), mark: seal(t.name), sub: `Since ${later(ago(t.since))}. ${t.used ? "Last used " + later(ago(t.used)) : "Not used yet"}.`, take: () => call("forget_helper", { id: t.id }), done: "Removed. It has to ask again." })),
          "None yet. Press “Always for this login” when a helper asks."))),
    group("Chrome", [
      link("chrome", st.chrome ? "Chrome is connected" : "Connect Chrome", st.chrome ? "It fills pages and saves new logins" : "To fill pages and save new logins", () => app.go({ page: "chrome" })),
      sw("Offer to save new logins", "offer_save"),
      sw("Save and use passkeys", "passkeys_on")],
      h("div", { class: "sublist" }, h("h3", { tabindex: "-1" }, "Never save for these sites"),
        outList("group-box", (s.never || []).map((a) => ({ name: plain(a.replace(/^https:\/\//, "")), take: () => call("set", { never_remove: a }), done: "Removed. Saving is offered there again." })),
          "No sites. Saving is offered everywhere."))),
    group("Your wallet", [
      link("plus", "Bring logins over", "From Chrome or another wallet", () => app.go({ page: "import" })),
      link("trash", "Bin", "Removed things are kept for 30 days", () => app.go({ page: "bin" })),
      backup,
      link("lock", "Change the passphrase", null, async () => { let renew; try { renew = (await call("open")).renew; } catch (e) { return oops(e); } renew ? app.renew() : app.go({ page: "passphrase" }); }), // opened with the recovery key: the old one is not asked for
      link("key", "Make a new recovery key", "If the paper is lost, or somebody saw it", () => app.go({ page: "recovery" }))]));
  page.classList.add("settings");
  return page;
}

export async function recovery(app) {
  const pass = secretInput({ id: "again", autofocus: true }), error = h("p", { class: "error", role: "alert" });
  const leave = () => app.go({ page: "settings" });
  const box = h("div", { class: "import newkey" },
    h("form", { class: "edit", onkeydown: (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } }, onsubmit: async (e) => {
      e.preventDefault();
      if (!pass.input.value) { error.textContent = "Type your passphrase first."; return pass.input.focus(); }
      try {
        const { recovery: key } = await call("new_recovery", { p: pass.input.value });
        const paper = keyPaper(key), copy = btn("Copy", { class: "copier", onclick: () => copyText(key, copy) }, "copy");
        const title = h("h2", { tabindex: "-1" }, "Write it down now. You see it only this once.");
        const done = h("div", { class: "line" }, btn("I wrote it down", { class: "primary", onclick: () => { paper.textContent = ""; app.dirty = null; leave(); } }), copy);
        fill(box, title, paper, done);
        // The old key is dead already: leaving by a slip would leave the owner without any.
        app.dirty = (then) => {
          if (!done.isConnected) return;
          const ask = confirmLine("Did you write the new key down? You cannot see it again.", "Yes, leave", then, () => { ask.replaceWith(done); title.focus(); }, "Stay here");
          done.replaceWith(ask);
        };
        app.dirty.guard = true;
        title.focus();
      } catch (err) { error.textContent = err.why || "That did not work."; pass.input.select(); pass.input.focus(); }
    } }, h("div", { class: "sheet typed" }, h("p", { class: "muted" }, "The key you have now stops working. Your passphrase stays the same."),
        h("div", { class: "control" }, h("label", { for: "again" }, "Your passphrase"), pass.el, error)),
      h("div", { class: "line end" }, btn("Cancel", { onclick: leave }), btn("Make a new key", { type: "submit", class: "primary" }))));
  return shell(app, "A new recovery key", box);
}

export async function passphrase(app) {
  const part = (id, label, extra = {}) => { const b = secretInput({ id, ...extra }); return [b, h("div", { class: "control" }, h("label", { for: id }, label), b.el)]; };
  const [old, oldBox] = part("old", "The one you use now", { autofocus: true }), [one, oneBox] = part("new1", "New passphrase"), [two, twoBox] = part("new2", "New one again");
  const m = meter(), errors = new Map();
  for (const [box, part] of [[old, oldBox], [one, oneBox], [two, twoBox]]) { const e = h("p", { class: "error", role: "alert" }); errors.set(box, e); part.append(e); }
  const calm = () => errors.forEach((e) => { e.textContent = ""; });
  one.input.addEventListener("input", () => { const s = strength(one.input.value); m.set(s.score, s.text); });
  const make = btn("Make one for me", { class: "link", onclick: async () => {
    try {
      const r = await call("generate", { length: 5, words: true, symbols: false, digits: false });
      one.input.value = r.value; two.input.value = ""; one.show(true);
      const s = strength(r.value); m.set(s.score, s.text);
      calm(); two.input.focus();
    } catch (e) { oops(e); }
  } }, "dice");
  oneBox.firstChild.replaceWith(h("div", { class: "line spread tight" }, h("label", { for: "new1" }, "New passphrase"), make));
  oneBox.insertBefore(m, errors.get(one));
  const wrong = (box, why) => { errors.get(box).textContent = why; box.input.select(); box.input.focus(); };
  const leave = () => app.go({ page: "settings" });
  const page = shell(app, "Change the passphrase",
    h("form", { class: "edit secrets", onkeydown: (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } }, onsubmit: async (e) => {
      e.preventDefault();
      calm();
      if (!old.input.value) return wrong(old, "Type the one you use now first.");
      if (strength(one.input.value).score < 2) return wrong(one, "Choose a longer one. It protects everything.");
      if (one.input.value !== two.input.value) return wrong(two, "The two new ones are not the same.");
      try { await call("change_passphrase", { old: old.input.value, new: one.input.value }); await leave(); toast("Passphrase changed."); }
      catch (err) { wrong(old, err.why || "That did not work."); }
    } }, h("div", { class: "sheet typed" }, oldBox, oneBox, twoBox),
      h("div", { class: "actions" }, h("div", { class: "actions-in line end" }, btn("Cancel", { onclick: leave }), btn("Change it", { type: "submit", class: "primary" })))));
  page.classList.add("has-actions", "tall-form");
  return page;
}
