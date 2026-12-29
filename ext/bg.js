// The extension's middle: one line to SayPlease on this computer (native messaging), and the steps of a sign-in. Passwords pass through here into a page and are not kept.
const HOST = "sayplease.host"; let port = null, n = 0, tries = 0; const wait = new Map();
const S = { up: false, locked: true, passkeys: true, offer: true, never: [], test: false }, offers = new Map();   // offers: tab -> one login that was sent and may be saved
const users = new Map(), pending = new Map(), moved = new Map(), KEEP = 600000;      // the user name typed on an earlier page; offers still waiting for the page; when a tab last went somewhere
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch { return null; } };

function connect() {
  if (port) return;
  try { port = chrome.runtime.connectNative(HOST); } catch { return; }
  port.onMessage.addListener(async (m) => {
    if ("do" in m) { try { const ok = await fromSayPlease(m); if (m.id) port?.postMessage({ id: m.id, ok }); } catch (e) { if (m.id) port?.postMessage({ id: m.id, no: e.code || "page", why: String(e.message || e).slice(0, 200) }); } return; }
    const w = wait.get(m.id); if (!w) return; wait.delete(m.id); "no" in m ? w[1](Object.assign(new Error(m.why || m.no), { code: m.no })) : w[0](m.ok);
  });
  port.onDisconnect.addListener(() => { void chrome.runtime.lastError; port = null; S.up = false; for (const [, no] of wait.values()) no(Object.assign(new Error("SayPlease is not running."), { code: "off" })); wait.clear(); badge(); setTimeout(connect, Math.min(30000, 1000 * 2 ** tries++)); });
  ask({ do: "hello", version: chrome.runtime.getManifest().version }).then((r) => { S.up = true; S.locked = r.locked; tries = 0; badge(); }, () => {});
}
const ask = (d) => new Promise((ok, no) => { if (!port) return no(Object.assign(new Error("SayPlease is not running."), { code: "off" })); const id = "c" + ++n; wait.set(id, [ok, no]); port.postMessage({ id, ...d }); });
chrome.runtime.onInstalled.addListener(connect); chrome.runtime.onStartup.addListener(connect);
chrome.alarms.create("stay", { periodInMinutes: 0.5 }); chrome.alarms.onAlarm.addListener(connect); connect();

function badge() { chrome.action.setBadgeBackgroundColor({ color: "#2a53b4" }); chrome.action.setBadgeText({ text: offers.size ? "+" : S.up ? "" : "!" }); }

// ---- frames of a tab, each with the address the browser knows it by
async function frames(tab) { return ((await chrome.webNavigation.getAllFrames({ tabId: tab })) || []).map((f) => ({ id: f.documentId, frame: f.frameId, top: f.frameId === 0, origin: originOf(f.url), url: f.url })).filter((f) => f.origin); }
async function tell(tab, f, m) {
  const go = () => chrome.tabs.sendMessage(tab, { ...m, origin: f.origin }, { documentId: f.id });
  try { return await go(); } catch { try { await chrome.scripting.executeScript({ target: { tabId: tab, documentIds: [f.id] }, files: ["page.js"] }); return await go(); } catch { return null; } }
}
async function views(tab, origin, more) {
  const all = await frames(tab), top = all.find((f) => f.top); if (!top) return { top: null, list: [] };
  const list = []; for (const f of all) if (f.origin === origin || f.top) { const v = await tell(tab, f, { do: "look", ...more }); if (v) list.push({ f, ...v }); }
  return { top, list };
}
const place = async (tab) => { const t = await chrome.tabs.get(tab).catch(() => null), u = t?.url && new URL(t.url); return t ? { title: (t.title || "").slice(0, 120), address: u ? u.origin + u.pathname.slice(0, 120) : "" } : null; };

async function fromSayPlease(m) {
  if (m.do === "state") {
    const was = S.locked;
    Object.assign(S, { locked: m.locked, passkeys: m.passkeys, offer: m.offer, test: !!m.test, ...(m.never && { never: m.never }) }); if (!m.offer) offers.clear(); badge();
    if (was && !m.locked) setTimeout(unlocked, 0);                                    // after this answer: it asks SayPlease again
    return true;
  }
  if (m.do === "reload") { setTimeout(() => chrome.runtime.reload(), 200); return true; }      // the files on disk are newer than what Chrome loaded
  if (m.do === "find") {
    const L = (await chrome.tabs.query({})).filter((t) => originOf(t.url) === m.origin).sort((a, b) => (b.active - a.active) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
    if (!L[0]) return null;
    let best = null;                                                        // several pages of the same site: the one that asks for a login
    for (const t of L.slice(0, 8)) {
      const { list } = await views(t.id, m.origin), v = list.find((x) => x.f.top), any = list.some((x) => x.user || x.pass || x.code || x.key || x.fresh);
      if (!best || (any && !best.any)) best = { t, any, f: v?.f };
      if (any) break;
    }
    const who = best.f?.origin === m.origin ? await tell(best.t.id, best.f, { do: "who" }) : null;
    return { tab: best.t.id, title: best.t.title || "", who: who || [] };
  }
  if (m.do === "sign_in") return signIn(m);
  if (m.do === "approve_code") return approveCode(m);
  if (m.do === "new_password") return newPassword(m);
  if (m.do === "open") return openPage(m);
  throw new Error("unknown");
}

// Name, password, code, passkey: whatever the page shows next, until no sign-in field is left. Every value is asked for one by one, with the address of the very document it goes into.
async function signIn(m) {
  const did = [], end = Math.min(Date.now() + 75000, m.end || Infinity), tab = m.tab, x = m.device ? { device: m.device } : {};      // device: the code an app's sign-in is for, so that no field gets typed over it
  let quiet = 0, sent = 0, passes = 0, codes = 0, users = 0, keyed = false, state = "form", odd = false;
  const give = async (f, slot) => { const value = await ask({ do: "take", grant: m.grant, slot, origin: f.origin }); const k = await tell(tab, f, { do: "fill", slot, value, ...x }); if (k) did.push(slot); return k; };
  try {
    while (Date.now() < end) {
      const { top, list } = await views(tab, m.origin, x);
      if (!top) { state = sent ? "unclear" : "form"; break; }
      const at = (k) => list.find((v) => v[k] && v.f.origin === m.origin) || list.find((v) => v[k]);
      if (list.some((v) => v.robot)) { state = "check"; break; }
      const c = at("code"), p = at("pass"), u = at("user"), k = at("key");
      if (list.some((v) => v.fresh && !v.pass)) { state = "check"; break; }          // a page that wants a new password is not a sign-in
      if (p && m.has.password) {
        quiet = 0; if (passes && (p.bad || passes > 1)) { state = "wrong"; break; }
        if (passes) { await nap(1200); const again = (await views(tab, m.origin, x)).list.find((v) => v.pass); if (!again) continue; if (again.bad || Date.now() - sent > 6000) { state = "wrong"; break; } continue; }
        if (u && u.f.id === p.f.id && !u.userSet && m.has.user) await give(u.f, "user");
        if (await give(p.f, "password")) { await nap(120); await tell(tab, p.f, { do: "press", ...x }); sent = Date.now(); passes++; await nap(900); }
      } else if (c && !p) {
        quiet = 0; if (!m.has.code) { state = "code"; break; } if (codes > 1) { state = "wrong"; break; }
        if (codes && Date.now() - sent < 4000) { await nap(700); continue; }
        if (await give(c.f, "code")) { await nap(250); await tell(tab, c.f, { do: "press", ...x }); sent = Date.now(); codes++; await nap(1200); }
      } else if (k && m.has.passkey && !keyed && !(p && m.has.password)) {
        quiet = 0; keyed = true; await tell(tab, k.f, { do: "key", ...x }); did.push("passkey"); sent = Date.now(); await nap(1500);
      } else if (u && !p && m.has.user && !u.userSet && users < 2) {
        quiet = 0; if (await give(u.f, "user")) { await nap(120); await tell(tab, u.f, { do: "press", ...x }); users++; await nap(900); } else await nap(400);
      } else if (u || p || c) { if (++quiet > 12) { state = p && !m.has.password ? "check" : list.some((v) => v.bad) ? "wrong" : "form"; break; } await nap(500); }
      else { quiet++; if (quiet > (sent ? 3 : 10)) { state = sent ? "in" : "form"; break; } await nap(500); }
      if (sent && top.origin !== m.origin && !odd) { odd = true; if (!list.some((v) => v.pass || v.code)) { state = "in"; await nap(600); break; } }
    }
  } finally { for (const f of await frames(tab).catch(() => [])) await tell(tab, f, { do: "clear" }); }
  return { state, did, page: await place(tab) };
}

// An app's code (docs/LINK.md): open the service's page, sign in if it asks, and press confirm once, only when the page shows that very code and nothing speaks against it.
async function approveCode(m) {
  if (originOf(m.url) !== m.origin) throw new Error("not that page");
  let t; try { t = await chrome.tabs.create({ url: m.url, active: true }); } catch { t = (await chrome.windows.create({ url: m.url, focused: true })).tabs[0]; }
  const tab = t.id, end = Date.now() + m.ms; let state = "look", last = "", since = 0, signs = 0, switched = false;
  const top = async () => (await chrome.tabs.get(tab).catch(() => null))?.status === "complete" ? (await frames(tab)).find((f) => f.top && f.origin === m.origin) : null;
  const press = (f) => chrome.tabs.sendMessage(tab, { do: "device", device: m.code, user: m.user, origin: f.origin, press: true }, { documentId: f.id }).catch(() => null);      // sent once: a press is never repeated
  try {
    while (Date.now() < end && await chrome.tabs.get(tab).catch(() => null)) {
      await nap(600);
      const f = await top(); if (!f) continue;
      const r = await tell(tab, f, { do: "device", device: m.code, user: m.user }); if (!r) continue;
      const same = r === last; last = r; if (!same) since = Date.now();
      if (r === "wait" && Date.now() - since > 20000) break;                       // drawn long ago and still not clearly the confirm page: the owner looks
      if (r === "fields") {
        if (signs++ > 2) break;
        const s = await signIn({ ...m, tab, device: m.code, end }); last = ""; if (s.state === "check" || s.state === "wrong") break;
        continue;
      }
      if (!same) continue;                                                          // a page still being drawn: read it twice
      if (r === "wrong_code") { state = "wrong_code"; break; }
      if (r === "account") break;
      if (r === "switch") { if (switched) break; switched = true; await press(f); last = ""; continue; }
      if (r !== "ready") continue;
      await ask({ do: "may", grant: m.grant, origin: f.origin });
      const did = await press(f);
      if (did && did !== "pressed") { last = ""; continue; }                          // the page changed under us: nothing was clicked
      state = "unsure";                                                               // from here on never a second press
      for (let i = 0; i < 30 && state === "unsure"; i++) { await nap(500); const g = await top(); if (g && await tell(tab, g, { do: "done", device: m.code })) state = "confirmed"; }
      break;
    }
  } finally {
    for (const f of await frames(tab).catch(() => [])) await tell(tab, f, { do: "clear" });
    if (state !== "confirmed") { const now = await chrome.tabs.update(tab, { active: true }).catch(() => null); if (now) await chrome.windows.update(now.windowId, { focused: true }).catch(() => {}); }
  }
  return { state };
}

async function newPassword(m) {
  const { list } = await views(m.tab, m.origin), v = list.find((x) => x.fresh) || (!m.known && list.find((x) => x.pass));      // a login that exists: only a field that is clearly for a new password
  if (!v) return { state: "no_field" };
  const did = [], give = async (slot, as = slot) => { const value = await ask({ do: "take", grant: m.grant, slot, origin: v.f.origin }); if (value && await tell(m.tab, v.f, { do: "fill", slot: as, value })) did.push(as); };
  let how, left = 0;
  try {                                                                       // a helper's: always sent, and nothing of it stays in the page
    if (v.user) await give("user");
    await give("password", v.fresh ? "fresh" : "password");
    if (!did.includes("fresh") && !did.includes("password")) return { state: "no_field" };
    await nap(200); how = await tell(m.tab, v.f, { do: "press" }); await nap(2500);
  } finally { for (const f of await frames(m.tab).catch(() => [])) left += await tell(m.tab, f, { do: "clear" }) || 0; }
  return { state: how === "nothing" || how === "invalid" || (how === "enter" && left) ? "unsent" : "done", did, page: await place(m.tab) };
}

// ---- the owner's own use: the button in the toolbar and the shortcut. Not a button inside pages: a page or a helper could press that.
async function fill(tab, item) {
  const all = await frames(tab); let done = 0;
  for (const f of all) {
    const v = await tell(tab, f, { do: "look" }); if (!v || !(v.user || v.pass || v.code)) continue;
    let s; try { s = await ask({ do: "fill", item, origin: f.origin }); } catch (e) { if (e.code === "site" && !f.top) continue; throw e; }
    if (v.user && s.user) done += await tell(tab, f, { do: "fill", slot: "user", value: s.user }) || 0;
    if (v.pass && s.password) done += await tell(tab, f, { do: "fill", slot: "password", value: s.password }) || 0;
    if (v.code && s.code) done += await tell(tab, f, { do: "fill", slot: "code", value: s.code }) || 0;
  }
  return done;
}
const front = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
chrome.commands.onCommand.addListener(async (c) => { if (c !== "fill") return; const t = await front(), o = originOf(t?.url); if (!o) return;
  try { const r = await ask({ do: "match", origin: o }); if (r.locked) return void ask({ do: "window", unlock: true }); if (r.items[0]) await fill(t.id, r.items[0].id); } catch {} });

// ---- the owner's own pages, asked for in SayPlease's window: open a site and fill it (never send it), or the page for a new password
async function changePage(url) {
  const o = new URL(url).origin, get = (p) => fetch(o + p, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(5000) });
  try {
    const r = await get("/.well-known/change-password"); if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) return url;
    if ((await get("/.well-known/resource-that-should-not-exist-whose-status-code-should-not-be-200")).ok) return url;      // a site that says yes to anything
    return o + "/.well-known/change-password";
  } catch { return url; }
}
async function openPage(m) {
  if (!originOf(m.url)) throw new Error("not a page");
  const url = m.change ? await changePage(m.url) : m.url;
  let t; try { t = await chrome.tabs.create({ url, active: true }); await chrome.windows.update(t.windowId, { focused: true }); } catch { t = (await chrome.windows.create({ url, focused: true })).tabs[0]; }
  let filled = 0;
  for (let i = 0; m.item && !filled && i < 16; i++) {
    await nap(400); const now = await chrome.tabs.get(t.id).catch(() => null); if (!now) break;
    if (now.status === "complete") try { filled = await fill(t.id, m.item); } catch { break; }
  }
  return { opened: url, filled };
}

// ---- saving: a login was sent. Wait for the page, ask SayPlease whether it is new, then open our popup. The buttons are only there, never in a page.
const drop = (tab) => { if (offers.delete(tab)) badge(); };
const keyOf = (x) => x.origin + "\0" + x.user + "\0" + x.password;
async function stillWrong(tab, origin) {                                            // is the form still there, with an error?
  const end = Date.now() + 1500, since = Date.now() - 500;
  while (Date.now() < end && !(moved.get(tab) > since)) await nap(150);
  for (let i = 0; i < 40; i++) { const t = await chrome.tabs.get(tab).catch(() => null); if (!t) return true; if (t.status === "complete") break; await nap(150); }
  await nap(250);
  return (await views(tab, origin)).list.some((v) => v.pass && v.bad);
}
async function seen(tab, x) {
  const old = pending.get(tab) || offers.get(tab);
  if (old && keyOf(old) === keyOf(x)) return;                                       // the click, the submit and the leaving are one login
  pending.set(tab, x);
  try {
    if (await stillWrong(tab, x.origin)) return;
    if (pending.get(tab) !== x) return;
    await offer(tab, x);
  } finally { if (pending.get(tab) === x) pending.delete(tab); }
}
// new, changed, or nothing to offer. While locked nobody can tell, so it is kept until the unlock.
async function offer(tab, x) {
  let k = S.locked ? "locked" : await ask({ do: "known", origin: x.origin, user: x.user, password: x.password }).catch(() => "skip");
  if (k === "locked" && S.never.includes(x.origin)) k = "skip";
  if (!["new", "changed", "locked"].includes(k)) return drop(tab);
  const now = Object.assign(x, { id: "save:" + tab + ":" + ++n, locked: k === "locked", changed: k === "changed" });
  offers.set(tab, now); badge();
  setTimeout(() => { if (offers.get(tab) === now) drop(tab); }, Math.max(1000, x.t + KEEP - Date.now()));
  show(tab, now);
}
async function show(tab, x) {
  try {
    const t = await front(); if (t?.id !== tab) throw new Error("another page is in front");
    await chrome.action.openPopup();
  } catch {
    chrome.notifications.create(x.id, { type: "basic", iconUrl: "i128.png", title: x.locked ? "Unlock SayPlease to save this login" : x.changed ? "Change the password in SayPlease?" : "Save this login in SayPlease?",
      message: `${new URL(x.origin).host}${x.user ? ", " + x.user : ""}`, buttons: [{ title: x.locked ? "Unlock" : x.changed ? "Change it" : "Save" }, { title: "Not now" }] });
  }
}
async function unlocked() { for (const [tab, x] of [...offers]) if (x.locked) await offer(tab, x); }

async function save(tab, id) {
  const x = offers.get(tab); if (!x || x.id !== id) return false;
  await ask({ do: "save_seen", origin: x.origin, user: x.user, password: x.password, page: x.page });      // if this fails the offer stays
  drop(tab); return true;
}
chrome.notifications.onButtonClicked.addListener((id, b) => { const tab = +id.split(":")[1], x = offers.get(tab); chrome.notifications.clear(id); if (x?.id !== id) return;
  if (b === 1) return drop(tab); if (x.locked) return void ask({ do: "window", unlock: true }).catch(() => {}); save(tab, id).catch(() => {}); });
chrome.tabs.onRemoved.addListener((t) => { drop(t); pending.delete(t); moved.delete(t); for (const k of users.keys()) if (k.startsWith(t + "|")) users.delete(k); });
for (const e of [chrome.webNavigation.onCommitted, chrome.webNavigation.onHistoryStateUpdated]) e.addListener((d) => { if (d.frameId === 0) moved.set(d.tabId, Date.now()); });

chrome.runtime.onMessage.addListener((m, s, back) => {
  if (s.id !== chrome.runtime.id) return;
  // our popup, not a page. Opened as a tab it counts only for a test wallet: a program that clicks in pages could open it there.
  const page = !!s.tab && !(S.test && s.url?.startsWith(chrome.runtime.getURL("popup.html"))), o = page && s.origin ? originOf(s.origin) : null;      // "null" (a sandboxed page) stays nobody
  const go = async () => {
    if (page) {
      if (!o) return { none: true };
      if (m.do === "pk_state") return { ok: S.up && !S.locked && S.passkeys };
      if (m.do === "pk_get" || m.do === "pk_make") {
        if (!S.up || !S.passkeys || (s.frameId !== 0 && originOf(s.tab.url) !== o)) return { none: true };
        try { const ok = await ask({ do: m.do, origin: o, rp: m.rp, rp_name: m.rp_name, challenge: m.challenge, allow: m.allow, exclude: m.exclude, algs: m.algs, user: m.user, title: String(m.title || "").slice(0, 120) }); return ok ? { ok } : { none: true }; }
        catch (e) { return ["denied", "late", "known", "busy"].includes(e.code) ? { no: e.code } : { none: true }; }
      }
      if ((m.do === "seen" || m.do === "user") && S.up && S.offer && (s.frameId === 0 || o === originOf(s.tab.url))) {     // never from a frame of somebody else
        const key = s.tab.id + "|" + o, user = String(m.user || "").slice(0, 200);
        if (m.do === "user") { if (user) users.set(key, { user, t: Date.now() }); return null; }
        const earlier = users.get(key), u = new URL(s.url || o);
        seen(s.tab.id, { origin: o, user: user || (earlier && Date.now() - earlier.t < KEEP ? earlier.user : ""), password: String(m.password).slice(0, 4096), page: (u.origin + u.pathname).slice(0, 500), t: Date.now() }).catch(() => {});
      }
      return null;
    }
    // from our own popup
    const t = await front(), at = originOf(t?.url);
    if (m.do === "start") { const x = offers.get(t?.id); let r = null; if (S.up && at) r = await ask({ do: "match", origin: at }).catch(() => null); return { up: S.up, site: at, offer: x ? { id: x.id, origin: x.origin, user: x.user, changed: x.changed, locked: x.locked } : null, ...(r || { locked: S.locked, items: [] }) }; }
    if (m.do === "fill") return { ok: await fill(t.id, m.item) };
    if (m.do === "save") return { ok: await save(t.id, m.id) };
    if (m.do === "skip") { drop(t.id); return { ok: true }; }
    if (m.do === "never") { const x = offers.get(t.id); if (x?.id !== m.id) return { ok: false }; await ask({ do: "never", origin: x.origin }); drop(t.id); return { ok: true }; }
    if (m.do === "window") { await ask({ do: "window", unlock: !!m.unlock }); return { ok: true }; }
    if (m.do === "generate") return { ok: await ask({ do: "generate" }) };
  };
  go().then(back, (e) => back({ no: e.code || "page", why: String(e.message || "").slice(0, 200) })); return true;
});
