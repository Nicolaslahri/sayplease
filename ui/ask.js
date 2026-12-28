// The question. Seen most often, so it says exactly what will happen and cannot be answered by accident.
import { call } from "./bridge.js";
import { h, fill, btn, icon, plain, oops, toast, hideAll } from "./dom.js";

const ARM = 700;
let current = null;

const HEAD = {
  sign_in: (w) => `${w} wants to sign in`,
  new_password: (w) => `${w} wants to make a new password`,
  save_passkey: (w) => `${w} wants to save a passkey`,
  use_passkey: (w) => `${w} wants to use a passkey`,
  run: (w) => `${w} wants to run a command`,
};
const WHAT = {
  sign_in: "SayPlease fills in the login. The helper does not see it.",
  new_password: "SayPlease makes it and keeps it. The helper does not see it.",
  save_passkey: "SayPlease keeps the passkey for this site.",
  use_passkey: "SayPlease signs you in with the passkey.",
  run: "The command below runs on this computer with your key.",
};

// The host is shown large; the rest of the address stays readable beside it.
function address(site) {
  const s = plain(site);
  const [, scheme = "", host = "", rest = ""] = s.match(/^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)(.*)$/is) || [];
  return h("p", { class: "address" },
    scheme && h("span", { class: "dim" }, scheme), h("wbr"),
    h("strong", null, host.split(/(?=[.\-:])/).map((p) => [h("wbr"), p])),
    rest && rest !== "/" && h("span", { class: "dim" }, rest));
}

export const asking = (q) => plain(q.title) || (HEAD[q.kind] || HEAD.sign_in)(plain(q.who));
asking.where = (q) => [
  q.site && h("div", { class: "where" }, h("span", { class: "label" }, "On this address"), address(q.site),
    q.page && q.page !== q.site && h("p", { class: "pageurl" }, "Page: ", plain(q.page))),
  q.command && h("div", { class: "where" }, h("span", { class: "label" }, "This exact command"), h("pre", { class: "command" }, plain(q.command)), q.page && h("p", { class: "pageurl" }, plain(q.page))),
];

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

export function showQuestion(q, done) {
  if (current?.id === q.id) return;
  const before = current ? current.before : document.activeElement;
  closeQuestion();
  hideAll();

  const choices = q.choices?.length ? q.choices : null;
  let pick = choices?.[0].id;
  const title = h("h1", { id: "q-title", tabindex: "-1" }, asking(q));
  const body = h("div", { class: "ask-body", tabindex: "-1" },
    title,
    h("p", { class: "what" }, WHAT[q.kind] || ""),
    q.warn && h("p", { class: "warn", role: "alert" }, icon("warn"), h("span", null, plain(q.warn))),
    asking.where(q),
    choices && h("fieldset", { class: "choices" }, h("legend", { class: "label" }, "Which login?"),
      choices.map((c, i) => h("label", null,
        h("input", { type: "radio", name: "pick", checked: i === 0, onchange: () => { pick = c.id; } }),
        h("span", { class: "who" }, h("strong", null, plain(c.name)), h("span", null, plain(c.user)))))),
    !(choices && !q.title) && (q.name || q.user || q.title || q.program) && h("dl", { class: "which" },
      !choices && q.name && [h("dt", null, q.kind === "run" ? "Key" : "Login"), h("dd", null, plain(q.name))],
      !choices && q.user && [h("dt", null, "User"), h("dd", null, plain(q.user))],
      // the heading normally names the helper; say it here when the engine wrote its own heading
      q.title && [h("dt", null, "Asked by"), h("dd", null, plain(q.who))],
      q.program && [h("dt", null, "Program"), h("dd", null, plain(q.program))]));

  let readyAt = Infinity, sawEnd = false, tabbed = false, sent = false, timer = 0, downAt = 0;
  const armed = () => performance.now() >= readyAt && !sent;
  const more = btn("Read to the end to allow", { class: "more wide", hidden: true, onclick: () => body.scrollBy({ top: body.clientHeight * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) });

  const answer = async (allow, minutes) => {
    if (!armed() || (allow && !sawEnd)) return;
    sent = true;
    state();
    try {
      await call("answer", { id: q.id, allow, minutes, ...(choices && { pick }) });
      closeQuestion();
      toast(allow ? (minutes ? "Allowed for today." : "Allowed.") : "Not allowed.", { seconds: 3 });
      done();
    } catch (e) { sent = false; state(); oops(e); }
  };
  const choice = (label, cls, allow, minutes) => {
    const b = btn(label, { class: cls + " wide", "aria-disabled": "true",
      onpointerdown: () => { downAt = performance.now(); },
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && (e.repeat || !tabbed || !armed())) e.preventDefault(); },
      onkeyup: (e) => { if (e.key === " " && (!tabbed || !armed())) e.preventDefault(); },
      onclick: (e) => {
        if (e.detail ? downAt < readyAt : !tabbed) return; // pressed before the buttons woke up, or never moved to
        answer(allow, minutes);
      } });
    if (allow) b.dataset.allow = "1";
    return b;
  };
  const allow = choice("Allow", "primary", true, 0);
  const half = q.minutes === true && choice("Allow for today", "", true, 1);
  const no = choice("No", "quiet", false, 0);
  const foot = h("div", { class: "ask-foot" }, h("i", { class: "bolt", "aria-hidden": "true" }), more, allow, h("div", { class: "pair" }, half, no));

  function state() {
    const awake = performance.now() >= readyAt && !sent;
    for (const b of [allow, half, no]) if (b) b.setAttribute("aria-disabled", String(!awake || (!!b.dataset.allow && !sawEnd)));
    more.hidden = sawEnd;
    allow.hidden = !sawEnd;
  }
  function measure() {
    if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4) sawEnd = true;
    state();
  }
  // The buttons wake up after a moment, again every time the window comes to the front.
  function arm() {
    clearTimeout(timer);
    tabbed = false;
    readyAt = performance.now() + ARM;
    foot.classList.remove("arming"); void foot.offsetWidth; foot.classList.add("arming");
    state();
    timer = setTimeout(state, ARM + 10);
  }
  const el = h("section", { class: "ask", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "q-title" },
    h("div", { class: "ask-in" }, h("div", { class: "brand" }, icon("sayplease", "mark"), "SayPlease"), body, foot));
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    tabbed = true;
    const all = [body, ...el.querySelectorAll("input:checked, button:not([hidden])")];
    const i = all.indexOf(document.activeElement.matches("input") ? el.querySelector("input:checked") : document.activeElement);
    e.preventDefault();
    all[i < 0 ? (e.shiftKey ? all.length - 1 : 1) : (i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
  });
  body.addEventListener("scroll", measure);
  const sizes = new ResizeObserver(() => { if (body.scrollHeight - body.scrollTop - body.clientHeight > 4) sawEnd = false; measure(); });
  window.addEventListener("focus", arm);

  document.getElementById("root").inert = true;
  fill(document.getElementById("over"), el);
  current = { id: q.id, before, off: () => { clearTimeout(timer); sizes.disconnect(); window.removeEventListener("focus", arm); } };
  title.focus({ preventScroll: true });
  const mine = current;
  document.fonts.ready.then(() => { if (current === mine) sizes.observe(body); });
  arm();
}
