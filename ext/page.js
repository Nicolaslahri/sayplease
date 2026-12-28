// Finds and fills the fields of a sign-in page. Does nothing until the extension asks, except noticing a login the owner typed (to offer saving it).
if (!globalThis.__sayplease) globalThis.__sayplease = (() => {
  const mine = new Map();                                                    // field -> what SayPlease put there
  const deep = (root, out = []) => { for (const e of root.querySelectorAll("*")) { if (e.matches("input,button,a,[role=button],[role=alert],[aria-invalid=true],iframe")) out.push(e); if (e.shadowRoot) deep(e.shadowRoot, out); } return out; };
  const seen = (e) => { const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8) return false; const s = getComputedStyle(e); return s.visibility === "visible" && s.display !== "none" && +s.opacity > 0.05 && r.bottom + scrollY > 0 && r.right > 0; };
  const words = (e) => [e.name, e.id, e.placeholder, e.getAttribute("aria-label"), e.autocomplete, ...(e.labels ? [...e.labels].map((l) => l.textContent) : [])].join(" ").toLowerCase();
  const said = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().toLowerCase().slice(0, 80);
  const CODE = /one.?time|\botp\b|totp|2fa|mfa|two.?(factor|step)|verification.?code|security.?code|auth\w*.?code|\b\d.digit|einmal|passcode/, USER = /user|e-?mail|login|phone|account|identifier|benutzer/;
  const GO = /^(log|sign) ?in\b|^continue$|^next$|^submit$|^verify|^confirm|^log ?on|^anmelden|^weiter|^einloggen|^continue with email|^reset|^save|^change|^update|^set |^create/, NOT = /google|apple|facebook|whatsapp|microsoft|github|passkey|forgot|sso|another|different|cancel|back|show|sign up|register/;
  function look() {
    const all = deep(document).filter(seen), inputs = all.filter((e) => e.tagName === "INPUT" && !e.disabled && !e.readOnly && !["hidden", "checkbox", "radio", "submit", "button", "file", "range", "color", "image"].includes(e.type));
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
    const l = look(), e = last && l.inputs.includes(last) ? last : l.pass || l.user || l.fresh[0], b = near(l, e);
    for (let i = 0; b?.disabled && i < 15; i++) await nap(100);
    if (b && !b.disabled) { b.click(); return "button"; }
    if (e?.form) { e.form.requestSubmit(); return "form"; }
    if (e) { for (const t of ["keydown", "keypress", "keyup"]) e.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); return "enter"; }
    return "nothing";
  }
  const sees = () => { const l = look(); return { user: !!l.user, userSet: !!l.user && mine.get(l.user) === l.user.value && !!l.user.value, pass: !!l.pass, code: !!l.code, fresh: l.fresh.length, key: !!l.key, robot: l.robot, bad: l.bad, focus: document.hasFocus(), ready: document.readyState }; };
  async function act(m) {
    if (self.origin !== m.origin) return null;                               // a sandboxed page only looks like the site: it is not the site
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
      if (m.slot === "code" && to.length > 1) { to.forEach((e, i) => put(e, m.value[i] || "")); last = to.at(-1); return 1; }
      if (m.slot === "user" && to[0].value === m.value) { mine.set(to[0], m.value); return 1; }
      for (const e of to) put(e, m.value); last = to[0]; return to.length;
    }
    if (m.do === "clear") { let n = 0; for (const [e, v] of mine) if (e.isConnected && e.type === "password" && e.value === v) { put(e, ""); n++; } mine.clear(); return n; }
  }
  chrome.runtime.onMessage.addListener((m, s, back) => { if (s.id !== chrome.runtime.id || s.tab) return; act(m).then(back, () => back(null)); return true; });
  // the owner typed a login: keep nothing here, tell the extension once
  let told = "";
  const notice = () => { try {
    const l = look(), p = (l.fresh.length ? l.fresh[0] : l.pass)?.value, field = l.fresh[0] || l.pass; if (!p || mine.get(field) === p) return;
    const user = l.user?.value || "", k = user + "\0" + p; if (k === told) return; told = k; chrome.runtime.sendMessage({ do: "seen", user, password: p });
  } catch {} };
  addEventListener("submit", notice, true);
  addEventListener("click", (e) => { const b = e.composedPath?.()[0]?.closest?.("button,[role=button],input[type=submit]"); if (b && GO.test(said(b))) notice(); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target?.type === "password") notice(); }, true);
  return true;
})();
