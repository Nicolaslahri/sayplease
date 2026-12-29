// First start (passphrase, recovery key, next steps) and unlocking.
import { call } from "./bridge.js";
import { h, fill, btn, icon, iconBtn, oops, toast, onHide, copyText } from "./dom.js";
import { chromeSteps, importFlow } from "./import.js";
import { frame } from "./ask.js";
import { walletArt, closeWallet, beforeClosing, shutWallet, dealPaper, dropPaper, refuse, beforeOpening, openWallet } from "./fx-wallet.js";

// A rough and careful guess at how hard a passphrase is to guess.
const COMMON = /password|passphrase|qwerty|azerty|letmein|welcome|iloveyou|admin|sayplease|monkey|dragon|football|secret|123456|111111/i;
export function strength(p) {
  if (!p) return { score: 0, text: "" };
  const words = p.split(/[\s\-_.]+/).filter((w) => w.length > 2);
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(p)) pool += 20;
  const unique = new Set(p).size;
  let bits = Math.min(p.length, unique * 2) * Math.log2(pool || 1) * 0.75;
  if (words.length >= 3) bits = Math.min(bits, new Set(words.map((w) => w.toLowerCase())).size * 12.5);
  if (COMMON.test(p)) bits -= 25;
  if (/(.)\1\1|1234|abcd/i.test(p)) bits -= 10;
  const score = p.length < 8 ? 0 : bits < 30 ? 0 : bits < 40 ? 1 : bits < 52 ? 2 : bits < 68 ? 3 : 4;
  return { score, text: ["Very easy to guess", "Easy to guess", "Okay. Longer is better", "Strong", "Very strong"][score] };
}
export function meter() {
  const bars = h("span", { class: "bars", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
  const text = h("span", null, "");
  const el = h("div", { class: "meter", "aria-live": "polite" }, bars, text);
  el.set = (score, label) => { el.dataset.score = label ? score : ""; text.textContent = label; };
  return el;
}

// The recovery key the way it should be written down: six groups on a sheet of paper.
export const keyPaper = (key) => h("div", { class: "paper" },
  h("p", { class: "heading" }, "SayPlease recovery key"),
  h("p", { class: "key", "aria-label": key }, key.split("-").map((g) => h("span", null, g))),
  h("p", { class: "small" }, "It opens your wallet if you forget the passphrase. Keep it on paper, away from this computer."));

const page = (cls, ...kids) => h("main", { class: `entry ${cls}` }, h("div", { class: "entry-in" }, kids));
// Into the wallet the way the unlock goes there: the leather goes down and is the pocket.
const openUp = (root, app, before) => app.enter(before ? () => { if (!document.getElementById("over").firstChild) openWallet(before, root.querySelector(".shell")); } : undefined);

// A box for a secret with the eye inside it.
export function secretInput(props) {
  const input = h("input", { type: "password", autocomplete: "off", spellcheck: "false", ...props });
  let off = null;
  const show = (on) => {
    input.type = on ? "text" : "password";
    const name = on ? "Hide what you typed" : "Show what you typed";
    eye.setAttribute("aria-label", name); eye.title = name;
    fill(eye, icon(on ? "eyeoff" : "eye"));
    off?.(); off = on ? onHide(() => show(false)) : null;
  };
  const eye = iconBtn("eye", "Show what you typed", { onclick: () => { show(input.type === "password"); input.focus(); } });
  return { input, show, el: h("div", { class: "peek-in" }, input, eye) };
}

export function unlockView(root, app, question, pressed, canStay) {
  let recovery = false, shownId;
  const locking = !!root.querySelector(".shell"); // the wallet was open a moment ago
  const box = secretInput({ id: "pass" }), input = box.input;
  const label = h("label", { for: "pass" }, "Passphrase");
  const error = h("p", { class: "error room", role: "alert" });
  input.addEventListener("input", () => { // written the way it stands on the paper, so it can be compared
    if (recovery && input.selectionStart === input.value.length) input.value = (input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").match(/.{1,4}/g) || []).join("-");
  });
  const go = btn("Unlock", { type: "submit", class: "primary wide" });
  const art = walletArt();
  const tick = h("input", { type: "checkbox" });
  const stay = canStay && h("label", { class: "tick-line" }, tick, "Don’t ask again on this computer");
  const top = h("div", { class: "entry-top" });
  const say = () => { go.lastChild.textContent = go.disabled ? "Unlocking" : shownId ? "Unlock to answer" : "Unlock"; };
  const other = btn("Use the recovery key", { class: "quiet", onclick: () => {
    recovery = !recovery;
    input.value = ""; error.textContent = "";
    box.show(recovery);
    if (stay) stay.hidden = recovery;
    input.classList.toggle("mono", recovery);
    label.textContent = recovery ? "Recovery key, from your paper" : "Passphrase";
    other.lastChild.textContent = recovery ? "Use the passphrase" : "Use the recovery key";
    input.focus();
  } });
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    if (!input.value) { error.textContent = recovery ? "Type the recovery key first." : "Type your passphrase first."; refuse(art); return input.focus(); }
    go.disabled = true; error.textContent = ""; say();
    try {
      const keep = !recovery && tick.checked;
      await call("unlock", recovery ? { recovery: input.value.trim() } : { p: input.value, ...(keep && { stay: true }) });
      input.value = "";
      if (keep && !(await call("settings")).stay) toast("Unlocked. But this computer could not keep the wallet open.", { seconds: 9 });
      if (recovery && !app.state.asked && (await call("open")).renew) { app.rest(); return renewView(root, app); }
      // A question that waits takes over in place; only the list is opened with a movement.
      const before = !shownId && !app.state.asked && beforeOpening(view);
      await openUp(root, app, before);
    } catch (err) {
      go.disabled = false; say();
      error.textContent = err.why || "That did not work. Try again.";
      refuse(art);
      input.select(); input.focus();
    }
  } }, label, box.el, stay, error, go);
  const view = h("main", { class: "entry lock" }, h("div", { class: "entry-in" }, top, h("div", { class: "hold" }, form, other)));
  // A question that waits is shown as it will be shown after the unlock: same bubble, same place.
  const waiting = (q) => {
    if (shownId === (q?.id ?? null)) return;
    shownId = q?.id ?? null;
    view.classList.toggle("asked", !!q);
    fill(top, q ? frame(q).el : [art, h("h1", null, "SayPlease is locked")]);
    say();
  };
  waiting(question);
  const from = locking && pressed && !question && !document.hidden && beforeClosing(root);
  fill(root, view);
  input.focus({ preventScroll: true });
  if (locking && !question) closeWallet(art, from);
  return waiting;
}

export function setupView(root, app) { first(root, app, false); }
// Opened with the recovery key: the forgotten passphrase gets a new one, and the used key is replaced by a new key.
export function renewView(root, app) { first(root, app, true); }

function first(root, app, renew) {
  choose();

  function choose() {
    const one = secretInput({ id: "p1", "aria-describedby": "strength" }), two = secretInput({ id: "p2" });
    const a = one.input, b = two.input;
    const m = meter(); m.id = "strength";
    const note = h("p", { class: "note-line room", role: "status" });
    const go = btn(renew ? "Use this one" : "Make my wallet", { type: "submit", class: "primary wide", disabled: true });
    const check = () => {
      const s = strength(a.value);
      m.set(s.score, s.text);
      note.textContent = b.value && !a.value.startsWith(b.value) ? "The two are not the same yet." : b.value && a.value === b.value && s.score < 2 ? "Make it longer to go on." : "";
      go.disabled = !(s.score >= 2 && a.value === b.value);
    };
    a.addEventListener("input", check); b.addEventListener("input", check);
    const make = btn("Make one for me", { class: "link", onclick: async () => {
      try {
        const r = await call("generate", { length: 5, words: true, symbols: false, digits: false });
        a.value = r.value; b.value = ""; one.show(true); check(); b.focus();
        note.textContent = "Learn these five words, then type them here.";
      } catch (e) { oops(e); }
    } }, "dice");
    // the wallet is born here: it lies open until it has its passphrase. A new passphrase is for a full one.
    const art = walletArt(renew ? undefined : "empty");
    const later = renew && btn("Later", { class: "quiet", onclick: () => openUp(root, app, beforeOpening(view)).then(() => toast("The old passphrase still counts. Choose a new one in Settings.", { seconds: 9 }), oops) });
    const form = h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true;
      go.ariaBusy = "true"; // pressed, not switched off
      const shut = renew ? null : shutWallet(art);
      try {
        const r = await call(...(renew ? ["change_passphrase", { new: a.value }] : ["create", { p: a.value }]));
        await shut;
        a.value = b.value = "";
        recoveryKey(r.recovery, beforeOpening(view));
      } catch (err) { go.disabled = false; go.ariaBusy = null; if (!renew) art.classList.add("empty"); note.textContent = err.why || "That did not work."; }
    } },
      h("div", { class: "line spread tight" }, h("label", { for: "p1" }, "Passphrase"), make), one.el, m,
      h("label", { for: "p2" }, "Type it again"), two.el, note, go);
    const view = page(renew ? "first choose renew" : "first choose",
      art,
      h("h1", null, renew ? "Choose a new passphrase" : "Choose a passphrase"),
      h("p", { class: "lead" }, renew ? "It takes the place of the one you forgot." : "It opens your wallet. It is the one thing you have to remember."),
      form, later);
    fill(root, view);
    a.focus();
  }

  function recoveryKey(key, before) {
    if (!key) return void app.enter().catch(oops);
    const paper = keyPaper(key);
    const copyBtn = btn("Copy", { class: "quiet copier", onclick: () => copyText(key, copyBtn) }, "copy");
    const title = h("h1", { tabindex: "-1" }, renew ? "Write down your new recovery key" : "Write down your recovery key");
    const done = btn("I wrote it down", { class: "primary wide", onclick: () => {
      dropPaper(view);
      paper.textContent = "";
      renew ? app.enter().catch(oops) : next();
    } });
    const acts = h("div", { class: "beside-main" }, done, copyBtn);
    const view = page("first key-page", title,
      h("p", { class: "lead" }, renew ? "You see it only this once. The old key does not work any more." : "You see it only this once."),
      paper, acts);
    fill(root, view);
    title.focus({ preventScroll: true });
    dealPaper(before, paper, [acts]);
  }

  async function next() {
    const step = (ic, title, text, fn) => h("button", { type: "button", class: "step", onclick: fn },
      icon(ic), h("span", null, h("strong", null, title), h("small", null, text)), icon("next"));
    const title = h("h1", { tabindex: "-1" }, "Your wallet is ready");
    let items = 0; // logins brought over already show as cards
    try { items = (await call("status")).items; } catch { /* the empty one then */ }
    const view = page("first ready", walletArt(items ? undefined : "new"), title,
      h("p", { class: "lead" }, "Two things to do now, or later in Settings."),
      h("div", { class: "steps-in" },
        step("chrome", "Connect Chrome", "Fill pages and save new logins", async () => { try { sub(await chromeSteps(next), "Connect Chrome"); } catch (e) { oops(e); } }),
        step("save", "Bring logins over", "From Chrome or another wallet", () => sub(importFlow(app, next), "Bring logins over"))),
      btn("Open my wallet", { class: "primary wide", onclick: () => openUp(root, app, beforeOpening(view)).catch(oops) }));
    fill(root, view);
    title.focus({ preventScroll: true });
  }

  function sub(node, name) {
    const title = h("h1", { tabindex: "-1" }, name);
    fill(root, h("main", { class: "entry first beyond" }, h("div", { class: "entry-in broad" },
      btn("Back", { class: "quiet back", onclick: next }, "back"), title, node)));
    title.focus();
  }
}
