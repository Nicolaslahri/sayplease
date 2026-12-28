// First start (passphrase, recovery key, next steps) and unlocking.
import { call } from "./bridge.js";
import { h, fill, btn, icon, oops, onHide } from "./dom.js";
import { chromeSteps, importFlow } from "./pages.js";
import { asking } from "./ask.js";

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

const page = (...kids) => h("main", { class: "entry enter" }, h("div", { class: "entry-in" }, kids));

export function unlockView(root, app, question) {
  let recovery = false, shownId;
  const input = h("input", { id: "pass", type: "password", autocomplete: "off", spellcheck: "false" });
  const label = h("label", { for: "pass" }, "Passphrase");
  const error = h("p", { class: "error", role: "alert" });
  const go = btn("Unlock", { type: "submit", class: "primary wide" });
  const top = h("div", { class: "entry-top" });
  const waiting = (q) => {
    if (shownId === (q?.id ?? null)) return;
    shownId = q?.id ?? null;
    fill(top, q
      ? [h("h1", null, asking(q)), h("div", { class: "asked" }, asking.where(q)), h("p", { class: "lead" }, "Unlock to see the question. Nothing happens until you allow it.")]
      : [icon("sayplease", "mark large"), h("h1", null, "SayPlease is locked")]);
  };
  waiting(question);
  const other = btn("Use the recovery key", { class: "quiet", onclick: () => {
    recovery = !recovery;
    input.value = ""; error.textContent = "";
    input.type = recovery ? "text" : "password";
    input.classList.toggle("mono", recovery);
    label.textContent = recovery ? "Recovery key" : "Passphrase";
    other.lastChild.textContent = recovery ? "Use the passphrase" : "Use the recovery key";
    input.focus();
  } });
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value || go.disabled) return;
    go.disabled = true; error.textContent = "";
    try {
      await call("unlock", recovery ? { recovery: input.value.trim() } : { p: input.value });
      input.value = "";
      await app.enter();
    } catch (err) {
      go.disabled = false;
      error.textContent = err.why || "That did not work. Try again.";
      input.select(); input.focus();
    }
  } }, label, input, error, go);
  fill(root, page(top, form, other));
  input.focus();
  return waiting;
}

export function setupView(root, app) {
  choose();

  function choose() {
    const a = h("input", { id: "p1", type: "password", autocomplete: "off", spellcheck: "false", "aria-describedby": "strength" });
    const b = h("input", { id: "p2", type: "password", autocomplete: "off", spellcheck: "false" });
    const m = meter(); m.id = "strength";
    const note = h("p", { class: "note-line", role: "status" });
    const go = btn("Make my wallet", { type: "submit", class: "primary wide", disabled: true });
    const check = () => {
      const s = strength(a.value);
      m.set(s.score, s.text);
      note.textContent = b.value && !a.value.startsWith(b.value) ? "The two are not the same yet." : "";
      go.disabled = !(s.score >= 2 && a.value === b.value);
    };
    a.addEventListener("input", check); b.addEventListener("input", check);
    const show = (on) => { a.type = b.type = on ? "text" : "password"; eye.lastChild.textContent = on ? "Hide" : "Show"; };
    const eye = btn("Show", { class: "quiet", onclick: () => { const on = a.type === "password"; show(on); if (on) onHide(() => show(false)); } });
    const make = btn("Make one for me", { class: "quiet", onclick: async () => {
      try {
        const r = await call("generate", { length: 5, words: true, symbols: false, digits: false });
        a.value = r.value; b.value = ""; show(true); onHide(() => show(false)); check(); b.focus();
        note.textContent = "Learn these five words, then type them below.";
      } catch (e) { oops(e); }
    } }, "dice");
    fill(root, page(
      icon("sayplease", "mark large"),
      h("h1", null, "Choose a passphrase"),
      h("p", { class: "lead" }, "It is the one thing you have to remember. It opens your wallet."),
      h("form", { onsubmit: async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        go.disabled = true;
        try { const r = await call("create", { p: a.value }); a.value = b.value = ""; recoveryKey(r.recovery); }
        catch (err) { go.disabled = false; note.textContent = err.why || "That did not work."; }
      } },
        h("label", { for: "p1" }, "Passphrase"), a, m,
        h("div", { class: "line spread" }, make, eye),
        h("label", { for: "p2" }, "Type it again"), b, note, go)));
    a.focus();
  }

  function recoveryKey(key) {
    const groups = key.split("-");
    const paper = h("div", { class: "paper" },
      h("p", null, "SayPlease recovery key"),
      h("p", { class: "key" }, groups.map((g, i) => [h("span", null, g + (i < groups.length - 1 ? "-" : "")), h("wbr")])),
      h("p", { class: "small" }, "It opens your wallet if you forget the passphrase. Keep this paper away from the computer."));
    const copyBtn = btn("Copy", { onclick: async () => {
      try { await navigator.clipboard.writeText(key); copyBtn.lastChild.textContent = "Copied"; }
      catch { getSelection().selectAllChildren(paper.querySelector(".key")); copyBtn.lastChild.textContent = "Selected. Press Ctrl+C"; }
    } }, "copy");
    const title = h("h1", { tabindex: "-1" }, "Write down your recovery key");
    fill(root, page(title,
      h("p", { class: "lead" }, "It is shown only this once."),
      paper,
      h("div", { class: "stack" }, copyBtn, btn("I wrote it down", { class: "primary wide", onclick: () => { paper.textContent = ""; next(); } }))));
    title.focus();
  }

  function next() {
    const step = (ic, title, text, fn) => h("button", { type: "button", class: "step", onclick: fn },
      icon(ic), h("span", null, h("strong", null, title), h("small", null, text)), icon("next"));
    const title = h("h1", { tabindex: "-1" }, "Your wallet is ready");
    fill(root, page(icon("sayplease", "mark large"), title,
      h("p", { class: "lead" }, "Two things you can do now, or later in Settings."),
      step("passkey", "Connect Chrome", "Fill pages and save new logins", async () => { try { sub(await chromeSteps(), "Connect Chrome"); } catch (e) { oops(e); } }),
      step("wallet", "Bring logins over", "From Chrome or another wallet", () => sub(importFlow(app), "Bring logins over")),
      btn("Open my wallet", { class: "primary wide", onclick: () => app.enter().catch(oops) })));
    title.focus();
  }

  function sub(node, name) {
    const title = h("h1", { tabindex: "-1" }, name);
    fill(root, h("main", { class: "pane solo enter" }, h("div", { class: "page" },
      btn("Back", { class: "quiet back", onclick: next }, "back"), title, node)));
    title.focus();
  }
}
