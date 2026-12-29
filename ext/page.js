// Finds and fills the fields of a sign-in page. Does nothing until the extension asks, except noticing a login the owner sent (to offer saving it). It puts no button into any page.
if (!globalThis.__sayplease) globalThis.__sayplease = (() => {
  const mine = new Map(), secrets = new Set();                               // field -> what SayPlease put there; the fields that got a password or a code
  let device = "";                                                           // set while signing in for an app's code: the field that holds the code is not one to fill
  const bare = (s) => String(s).replace(/[^a-z0-9]/gi, "").toUpperCase();
  const deep = (root, out = []) => { for (const e of root.querySelectorAll("*")) { if (e.matches("input,button,a,[role=button],[role=alert],[aria-invalid=true],iframe")) out.push(e); if (e.shadowRoot) deep(e.shadowRoot, out); } return out; };
  const seen = (e) => {                                                      // can a person see it? Its parents count too, and a place far off the page does not
    const r = e.getBoundingClientRect(), d = document.documentElement; if (r.width < 8 || r.height < 8) return false;
    if (getComputedStyle(e).visibility !== "visible" || r.right + scrollX <= 0 || r.bottom + scrollY <= 0 || r.left + scrollX >= Math.min(Math.max(d.scrollWidth, innerWidth), 3 * innerWidth) || r.top + scrollY >= Math.min(Math.max(d.scrollHeight, 3 * innerHeight), 10 * innerHeight)) return false;
    for (let a = e; a; a = a.parentElement || a.getRootNode().host) { const s = getComputedStyle(a); if (s.display === "none" || +s.opacity <= 0.05) return false; }
    return true;
  };
  const words = (e) => [e.name, e.id, e.placeholder, e.getAttribute("aria-label"), e.autocomplete, ...(e.labels ? [...e.labels].map((l) => l.textContent) : [])].join(" ").toLowerCase();
  const said = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().toLowerCase().slice(0, 80);
  const CODE = /one.?time|\botp\b|totp|2fa|mfa|two.?(factor|step)|verification.?code|security.?code|auth\w*.?code|\b\d.digit|einmal|passcode/, USER = /user|e-?mail|login|phone|account|identifier|benutzer/;
  const GO = /^(log|sign) ?in\b|^continue$|^next$|^submit$|^verify|^confirm|^log ?on|^anmelden|^weiter|^einloggen|^continue with email|^reset|^save|^change|^update|^set |^create/, NOT = /google|apple|facebook|whatsapp|microsoft|github|passkey|forgot|sso|another|different|cancel|back|show|sign up|register/;
  function look() {
    const all = deep(document).filter(seen); let inputs = all.filter((e) => e.tagName === "INPUT" && !e.disabled && !e.readOnly && !["hidden", "checkbox", "radio", "submit", "button", "file", "range", "color", "image"].includes(e.type));
    if (device) {
      const boxes = inputs.filter((e) => e.maxLength === 1), held = bare(boxes.map((e) => e.value).join("")) === bare(device);
      inputs = inputs.filter((e) => e.type === "password" || (bare(e.value) !== bare(device) && !(held && boxes.includes(e)) && !/(device|user)[\W_]{0,2}code/.test(words(e))));
    }
    const ac = (e) => (e.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    const pw = inputs.filter((e) => e.type === "password" || (mine.has(e) && ac(e).includes("current-password")));
    const single = inputs.filter((e) => e.maxLength === 1 && e.type !== "password");
    const code = inputs.filter((e) => e.type !== "password" && (ac(e).includes("one-time-code") || CODE.test(words(e))) && e.maxLength !== 1);
    const two = pw.length > 1 || pw.some((e) => ac(e).includes("new-password")) || pw.some((e) => /new|confirm|repeat|again|choose|create/.test(words(e)));
    const fresh = two ? pw.filter((e) => !ac(e).includes("current-password") && !/current|\bold\b|existing/.test(words(e))) : [];
    const pass = two && fresh.length ? pw.find((e) => !fresh.includes(e)) : pw[0];
    let user = inputs.find((e) => !code.includes(e) && ["text", "email", "tel", ""].includes(e.type) && (ac(e).some((a) => ["username", "email", "webauthn"].includes(a)) || e.type === "email"));
    user ||= inputs.find((e) => !code.includes(e) && !single.includes(e) && ["text", "email", "tel", ""].includes(e.type) && USER.test(words(e)) && !/search|coupon|newsletter/.test(words(e)));
    if (user && !pw.length && /subscribe|newsletter/.test(said(user.form || user))) user = undefined;
    const btn = all.filter((e) => e.matches("button,a,[role=button],input[type=submit]"));
    return { inputs, pass, user, fresh, code: code[0] || (single.length >= 4 && single.length <= 8 ? single : undefined), btn,
      key: btn.find((e) => /passkey/.test(said(e)) && !/create|add|learn|what/.test(said(e))),
      robot: !!document.querySelector("iframe[src*='recaptcha/api2/bframe'],iframe[src*='hcaptcha.com'][src*='challenge'],iframe[src*='challenges.cloudflare.com'],iframe[src*='arkoselabs']") && [...document.querySelectorAll("iframe[src*='recaptcha/api2/bframe'],iframe[src*='hcaptcha.com'][src*='challenge'],iframe[src*='arkoselabs']")].some(seen),
      bad: all.some((e) => (e.matches("[role=alert]") && said(e)) || e.matches("[aria-invalid=true]")) };
  }
  const near = (l, e) => {                                                   // the button that sends this field's form
    const f = e?.form, ok = (b) => !NOT.test(said(b));
    return (f && (l.btn.find((b) => b.form === f && (b.type === "submit") && ok(b)) || l.btn.find((b) => f.contains(b) && GO.test(said(b)) && ok(b)))) || l.btn.find((b) => GO.test(said(b)) && ok(b)) || (f && l.btn.find((b) => b.form === f && b.type === "submit"));
  };
  const put = (e, v) => {
    e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); mine.set(e, v);
    for (const t of ["keydown", "keypress"]) e.dispatchEvent(new KeyboardEvent(t, { bubbles: true, key: "Unidentified" }));
    e.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText" })); e.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Unidentified" })); e.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  let last;
  async function press() {
    const l = look(), e = last && l.inputs.includes(last) ? last : l.pass || l.user || l.fresh[0];
    if (device && !e) return "nothing";                                      // the sign-in is over: a button found now could be the one that confirms
    const b = near(l, e);
    for (let i = 0; b?.disabled && i < 15; i++) await nap(100);
    const f = b?.form || e?.form, stuck = !!f && (!b || b.type === "submit") && !f.noValidate && !b?.formNoValidate && !f.checkValidity();      // the browser will not send it
    if (b && !b.disabled) { b.click(); return stuck ? "invalid" : "button"; }
    if (e?.form) { e.form.requestSubmit(); return stuck ? "invalid" : "form"; }
    if (e) { for (const t of ["keydown", "keypress", "keyup"]) e.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); return "enter"; }
    return "nothing";
  }
  const sees = () => { const l = look(); return { user: !!l.user, userSet: !!l.user && mine.get(l.user) === l.user.value && !!l.user.value, pass: !!l.pass, code: !!l.code, fresh: l.fresh.length, key: !!l.key, robot: l.robot, bad: l.bad, focus: document.hasFocus(), ready: document.readyState }; };
  // The page of an app's code, read as a person would. "ready" only when it shows that code and no other, no other account, no field, and exactly one button that confirms.
  const YES = /^(yes, )?(confirm|authori[sz]e|approve|allow|continue|verify)( (the )?(code|device|access|log ?in))?$/, ELSE = /(another|different) account/;
  const DONE = /successfully|you(’|'| a)re (all set|logged in)|(code|device|log ?in) (is |has been |was )?(confirmed|approved|authori[sz]ed|complete)|you can (now )?(safely )?close this|return to (your |the )?(terminal|cli|command line|device|app)\b/i;
  const WRONG = /error|expired|invalid|denied|failed|went wrong|not (be |been )?(confirmed|approved|authori)|try again/i;
  const buttons = (all) => all.filter((e) => e.matches("button,[role=button],input[type=submit],input[type=button]") && !e.disabled && e.getAttribute("aria-disabled") !== "true");
  function shows() {
    const fields = [...document.querySelectorAll("input,select,textarea")].filter((e) => seen(e) && !["hidden", "password", "submit", "button"].includes(e.type));
    const text = [document.body.innerText, fields.filter((e) => e.maxLength === 1).map((e) => e.value).join(""), ...fields.filter((e) => e.maxLength !== 1).map((e) => e.value)].join("\n");
    return { all: deep(document).filter(seen), fields, text };
  }
  function read(user) {
    const l = look(); if (l.robot) return { state: "wait" };
    if (l.pass || l.user || l.code || l.fresh.length) return { state: "fields" };
    const { all, fields, text } = shows(), want = bare(device);
    const mails = [...new Set(text.toLowerCase().match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || [])];
    if (mails.some((x) => x !== String(user).toLowerCase())) { const other = all.filter((e) => e.matches("a,button,[role=button]") && ELSE.test(said(e))); return other.length === 1 ? { state: "switch", press: other[0] } : { state: "account" }; }
    const here = !!want && new RegExp("(?<![A-Z0-9])" + [...want].join("[\\s\\u2010-\\u2015-]*") + "(?![A-Z0-9])", "i").test(text);
    const others = (text.match(/(?<![A-Za-z0-9-])[A-Z0-9]{4}[-\u2010-\u2015][A-Z0-9]{4}(?![A-Za-z0-9-])/g) || []).some((x) => bare(x) !== want);
    if (others) return { state: here ? "wait" : "wrong_code" };
    const yes = buttons(all).filter((e) => YES.test(said(e)));
    const asks = fields.some((e) => !e.readOnly && !e.disabled && bare(e.value) !== want && !(e.maxLength === 1 && e.value && want.includes(bare(e.value))));
    return here && yes.length === 1 && !asks && !l.bad ? { state: "ready", press: yes[0] } : { state: "wait" };
  }
  function done() {                                                          // after the press: the page says it worked, and nothing is left to press
    const l = look(), { all, text } = shows();
    return !l.pass && !l.user && DONE.test(text) && !WRONG.test(text) && !buttons(all).some((e) => YES.test(said(e)));
  }
  async function act(m) {
    if (self.origin !== m.origin) return null;                               // a sandboxed page only looks like the site: it is not the site
    device = String(m.device || "");
    if (m.do === "device") { const r = read(m.user); if (!m.press || !r.press) return r.state; r.press.click(); return "pressed"; }
    if (m.do === "done") return done();
    if (m.do === "look") return sees();
    if (m.do === "who") {                                                    // a page that already knows who signs in shows the address and has no field to change it
      if (look().user) return [];
      const fixed = [...document.querySelectorAll("input")].filter((e) => (e.readOnly || e.disabled || e.type === "hidden") && /user|mail|login|identifier/i.test(e.name + e.id + e.type)).map((e) => e.value);
      return [...new Set((fixed.join(" ") + " " + (document.querySelector("main,form,[role=main]") || document.body).innerText.slice(0, 4000)).toLowerCase().match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || [])].slice(0, 5);
    }
    if (m.do === "press") return press();
    if (m.do === "key") { look().key?.click(); return true; }
    if (m.do === "fill") {
      const l = look(), to = m.slot === "password" ? [l.pass] : m.slot === "user" ? [l.user] : m.slot === "code" ? [].concat(l.code || []) : l.fresh; if (!to[0]) return 0;
      if (m.slot !== "user") for (const e of to) secrets.add(e);
      if (m.slot === "code" && to.length > 1) { to.forEach((e, i) => put(e, m.value[i] || "")); last = to.at(-1); return 1; }
      if (m.slot === "user" && to[0].value === m.value) { mine.set(to[0], m.value); return 1; }
      for (const e of to) put(e, m.value); last = to[0]; return to.length;
    }
    if (m.do === "clear") {                                                  // after a helper's sign-in: whatever the field has turned into, also one taken out of the page
      let n = 0; for (const e of secrets) if (e.value) { put(e, ""); n += e.isConnected; } secrets.clear(); mine.clear(); return n;
    }
  }
  chrome.runtime.onMessage.addListener((m, s, back) => { if (s.id !== chrome.runtime.id || s.tab) return; act(m).then(back, () => back(null)); return true; });
  // the owner sent a login: tell the extension. What SayPlease filled itself is left out. A page with a user name only (the first of two steps): the name is told.
  let told = "", at = 0, held = null, watch = 0;
  const tell = (m) => { const k = JSON.stringify(m); if (k === told && Date.now() - at < 2000) return; told = k; at = Date.now(); chrome.runtime.sendMessage(m).catch(() => {}); };
  const typed = () => { const l = look(), field = l.fresh[0] || l.pass; return { l, field, p: field?.value, user: l.user?.value || "" }; };
  const forget = () => { held = null; clearInterval(watch); watch = 0; };
  const sendHeld = () => { if (held && held.value && mine.get(held.field) !== held.value) tell({ do: "seen", user: held.user, password: held.value }); forget(); };
  function notice() { try {
    const { l, field, p, user } = typed();
    if (p && mine.get(field) !== p) { tell({ do: "seen", user, password: p }); forget(); }
    else if (!l.pass && !l.fresh.length && user && mine.get(l.user) !== user) tell({ do: "user", user });
  } catch {} }
  addEventListener("input", (e) => { try {                                   // a password the owner typed (not a script): kept in mind until it is sent or its field is gone
    const f = e.composedPath()[0]; if (!e.isTrusted || f?.tagName !== "INPUT" || !(f.type === "password" || f === held?.field)) return;
    const t = typed(); held = t.p ? { field: t.field, value: t.p, user: t.user } : null;
    watch ||= setInterval(() => {
      if (!held) return forget(); if (held.field.isConnected && seen(held.field)) return;
      const same = deep(document).find((x) => x.tagName === "INPUT" && x.type === "password" && x.value === held.value && seen(x));
      if (same) held.field = same; else sendHeld();                          // drawn again by a script, or really gone
    }, 300);
  } catch {} }, true);
  addEventListener("submit", notice, true);
  addEventListener("click", (e) => { try {
    const b = e.composedPath()[0]?.closest?.("button,a,[role=button],input[type=submit],input[type=button]"); if (!b || NOT.test(said(b))) return;
    const l = look(); if (GO.test(said(b)) || near(l, l.fresh[0] || l.pass || l.user) === b) notice();
  } catch {} }, true);
  addEventListener("keydown", (e) => { if (e.key === "Enter" && e.composedPath()[0]?.tagName === "INPUT") notice(); }, true);
  addEventListener("pagehide", () => { try {                                 // left at once, however it happened
    if (held) return sendHeld();
    const { l, user } = typed(); if (!l.pass && !l.fresh.length && user && mine.get(l.user) !== user) tell({ do: "user", user });
  } catch {} }, true);
  return true;
})();
