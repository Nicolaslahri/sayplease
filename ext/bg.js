// The extension's middle: one line to SayPlease on this computer (native messaging), and the steps of a sign-in. Passwords pass through here into a page and are not kept.
const HOST = "sayplease.host"; let port = null, n = 0, tries = 0; const wait = new Map();
const S = { up: false, locked: true, passkeys: true, offer: true }, offers = new Map();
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

function badge() { chrome.action.setBadgeBackgroundColor({ color: "#c8a24a" }); chrome.action.setBadgeText({ text: offers.size ? "+" : S.up ? "" : "!" }); }

// ---- frames of a tab, each with the address the browser knows it by
async function frames(tab) { return ((await chrome.webNavigation.getAllFrames({ tabId: tab })) || []).map((f) => ({ id: f.documentId, frame: f.frameId, top: f.frameId === 0, origin: originOf(f.url), url: f.url })).filter((f) => f.origin); }
async function tell(tab, f, m) {
  const go = () => chrome.tabs.sendMessage(tab, { ...m, origin: f.origin }, { documentId: f.id });
  try { return await go(); } catch { try { await chrome.scripting.executeScript({ target: { tabId: tab, documentIds: [f.id] }, files: ["page.js"] }); return await go(); } catch { return null; } }
}
async function views(tab, origin) {
  const all = await frames(tab), top = all.find((f) => f.top); if (!top) return { top: null, list: [] };
  const list = []; for (const f of all) if (f.origin === origin || f.top) { const v = await tell(tab, f, { do: "look" }); if (v) list.push({ f, ...v }); }
  return { top, list };
}
const place = async (tab) => { const t = await chrome.tabs.get(tab).catch(() => null), u = t?.url && new URL(t.url); return t ? { title: (t.title || "").slice(0, 120), address: u ? u.origin + u.pathname.slice(0, 120) : "" } : null; };

async function fromSayPlease(m) {
  if (m.do === "state") { Object.assign(S, { locked: m.locked, passkeys: m.passkeys, offer: m.offer }); if (m.locked) offers.clear(); badge(); return true; }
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
  if (m.do === "new_password") return newPassword(m);
  throw new Error("unknown");
}

// Name, password, code, passkey: whatever the page shows next, until no sign-in field is left. Every value is asked for one by one, with the address of the very document it goes into.
async function signIn(m) {
  const did = [], end = Date.now() + 75000, tab = m.tab; let quiet = 0, sent = 0, passes = 0, codes = 0, users = 0, keyed = false, state = "form", odd = false;
  const give = async (f, slot) => { const value = await ask({ do: "take", grant: m.grant, slot, origin: f.origin }); const k = await tell(tab, f, { do: "fill", slot, value }); if (k) did.push(slot); return k; };
  try {
    while (Date.now() < end) {
      const { top, list } = await views(tab, m.origin);
      if (!top) { state = sent ? "unclear" : "form"; break; }
      const at = (k) => list.find((v) => v[k] && v.f.origin === m.origin) || list.find((v) => v[k]);
      if (list.some((v) => v.robot)) { state = "check"; break; }
      const c = at("code"), p = at("pass"), u = at("user"), k = at("key");
      if (list.some((v) => v.fresh && !v.pass)) { state = "check"; break; }          // a page that wants a new password is not a sign-in
      if (p && m.has.password) {
        quiet = 0; if (passes && (p.bad || passes > 1)) { state = "wrong"; break; }
        if (passes) { await nap(1200); const again = (await views(tab, m.origin)).list.find((v) => v.pass); if (!again) continue; if (again.bad || Date.now() - sent > 6000) { state = "wrong"; break; } continue; }
        if (u && u.f.id === p.f.id && !u.userSet && m.has.user) await give(u.f, "user");
        if (await give(p.f, "password")) { await nap(120); await tell(tab, p.f, { do: "press" }); sent = Date.now(); passes++; await nap(900); }
      } else if (c && !p) {
        quiet = 0; if (!m.has.code) { state = "code"; break; } if (codes > 1) { state = "wrong"; break; }
        if (codes && Date.now() - sent < 4000) { await nap(700); continue; }
        if (await give(c.f, "code")) { await nap(250); await tell(tab, c.f, { do: "press" }); sent = Date.now(); codes++; await nap(1200); }
      } else if (k && m.has.passkey && !keyed && !(p && m.has.password)) {
        quiet = 0; keyed = true; await tell(tab, k.f, { do: "key" }); did.push("passkey"); sent = Date.now(); await nap(1500);
      } else if (u && !p && m.has.user && !u.userSet && users < 2) {
        quiet = 0; if (await give(u.f, "user")) { await nap(120); await tell(tab, u.f, { do: "press" }); users++; await nap(900); } else await nap(400);
      } else if (u || p || c) { if (++quiet > 12) { state = p && !m.has.password ? "check" : list.some((v) => v.bad) ? "wrong" : "form"; break; } await nap(500); }
      else { quiet++; if (quiet > (sent ? 3 : 10)) { state = sent ? "in" : "form"; break; } await nap(500); }
      if (sent && top.origin !== m.origin && !odd) { odd = true; if (!list.some((v) => v.pass || v.code)) { state = "in"; await nap(600); break; } }
    }
  } finally { for (const f of await frames(tab).catch(() => [])) await tell(tab, f, { do: "clear" }); }
  return { state, did, page: await place(tab) };
}

async function newPassword(m) {
  const { list } = await views(m.tab, m.origin), v = list.find((x) => x.fresh) || (!m.known && list.find((x) => x.pass));      // a login that exists: only a field that is clearly for a new password
  if (!v) return { state: "no_field" };
  const did = [], give = async (slot, as = slot) => { const value = await ask({ do: "take", grant: m.grant, slot, origin: v.f.origin }); if (value && await tell(m.tab, v.f, { do: "fill", slot: as, value })) did.push(as); };
  if (v.user) await give("user");
  await give("password", v.fresh ? "fresh" : "password");
  if (!did.includes("fresh") && !did.includes("password")) return { state: "no_field" };
  if (m.send) { await nap(200); await tell(m.tab, v.f, { do: "press" }); await nap(2500); for (const f of await frames(m.tab)) await tell(m.tab, f, { do: "clear" }); }
  return { state: m.send ? "done" : "filled", did, page: await place(m.tab) };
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

async function save(tab, id) { const x = offers.get(tab); if (!x || x.id !== id) return false; offers.delete(tab); badge(); await ask({ do: "save_seen", origin: x.origin, user: x.user, password: x.password }); return true; }
chrome.notifications.onButtonClicked.addListener((id, b) => { const tab = +id.split(":")[1]; chrome.notifications.clear(id); if (offers.get(tab)?.id !== id) return; if (b === 0) save(tab, id).catch(() => {}); else { offers.delete(tab); badge(); } });
chrome.tabs.onRemoved.addListener((t) => { if (offers.delete(t)) badge(); });

chrome.runtime.onMessage.addListener((m, s, back) => {
  if (s.id !== chrome.runtime.id) return;
  const page = !!s.tab, o = page && s.origin ? originOf(s.origin) : null;              // "null" (a sandboxed page) stays nobody
  const go = async () => {
    if (page) {
      if (!o) return { none: true };
      if (m.do === "pk_state") return { ok: S.up && !S.locked && S.passkeys };
      if (m.do === "pk_get" || m.do === "pk_make") {
        if (!S.up || !S.passkeys || (s.frameId !== 0 && originOf(s.tab.url) !== o)) return { none: true };
        try { const ok = await ask({ do: m.do, origin: o, rp: m.rp, rp_name: m.rp_name, challenge: m.challenge, allow: m.allow, exclude: m.exclude, algs: m.algs, user: m.user, title: String(m.title || "").slice(0, 120) }); return ok ? { ok } : { none: true }; }
        catch (e) { return ["denied", "late", "known", "busy"].includes(e.code) ? { no: e.code } : { none: true }; }
      }
      if (m.do === "seen" && S.up && !S.locked && S.offer && o === originOf(s.tab.url)) {     // never from a frame of somebody else
        const k = await ask({ do: "known", origin: o, user: String(m.user).slice(0, 200), password: String(m.password) }); if (k !== "new" && k !== "changed") return null;
        const id = "save:" + s.tab.id + ":" + ++n; offers.set(s.tab.id, { id, origin: o, user: String(m.user).slice(0, 200), password: String(m.password), changed: k === "changed" }); badge(); setTimeout(() => { if (offers.get(s.tab.id)?.id === id) { offers.delete(s.tab.id); badge(); } }, 300000);
        chrome.notifications.create(id, { type: "basic", iconUrl: "i128.png", title: k === "new" ? "Save this login in SayPlease?" : "Change the password in SayPlease?", message: `${new URL(o).host}${m.user ? ", " + m.user : ""}`, buttons: [{ title: k === "new" ? "Save" : "Change it" }, { title: "Not now" }] });
      }
      return null;
    }
    // from our own popup
    const t = await front(), at = originOf(t?.url);
    if (m.do === "start") { const x = offers.get(t?.id); let r = null; if (S.up && at) r = await ask({ do: "match", origin: at }).catch(() => null); return { up: S.up, site: at, offer: x ? { id: x.id, origin: x.origin, user: x.user, changed: x.changed } : null, ...(r || { locked: S.locked, items: [] }) }; }
    if (m.do === "fill") return { ok: await fill(t.id, m.item) };
    if (m.do === "save") return { ok: await save(t.id, m.id) };
    if (m.do === "skip") { offers.delete(t.id); badge(); return { ok: true }; }
    if (m.do === "window") { await ask({ do: "window", unlock: !!m.unlock }); return { ok: true }; }
    if (m.do === "generate") return { ok: await ask({ do: "generate" }) };
  };
  go().then(back, (e) => back({ no: e.code || "page", why: String(e.message || "").slice(0, 200) })); return true;
});
