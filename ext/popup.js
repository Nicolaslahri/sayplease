const m = document.getElementById("m"), send = (d) => chrome.runtime.sendMessage(d);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };
const btn = (c, x, f) => { const b = el("button", c, x); b.type = "button"; b.onclick = f; return b; };
const say = (t) => m.replaceChildren(el("p", "", t));
async function start() {
  const s = await send({ do: "start" }), out = [], host = s?.site ? new URL(s.site).host : "";
  if (!s?.up) return m.replaceChildren(el("h1", "", "SayPlease is not running"), el("p", "", "Start it from your apps, then open this again."));
  if (s.offer) out.push(el("h1", "", s.offer.changed ? "Change the password in SayPlease?" : "Save this login?"), el("p", "", [new URL(s.offer.origin).host, s.offer.user].filter(Boolean).join(", ")), btn("big", s.offer.changed ? "Change it" : "Save", async () => { const r = await send({ do: "save", id: s.offer.id }); say(r.no ? r.why : r.ok ? "Saved." : "That offer is gone."); }), btn("plain", "Not now", async () => { await send({ do: "skip" }); start(); }));
  else if (s.locked) out.push(el("h1", "", "SayPlease is locked"), btn("big", "Unlock", async () => { await send({ do: "window", unlock: true }); window.close(); }));
  else if (!host) out.push(el("p", "", "SayPlease works on web pages, not here."));
  else if (!s.items.length) out.push(el("h1", "", host), el("p", "", "No login for this site yet."));
  else {
    const u = el("ul"); for (const i of s.items) { const li = el("li"), b = btn("", "", async () => { const r = await send({ do: "fill", item: i.id }); r.no ? say(r.why) : r.ok ? window.close() : say("There is no field for it on this page."); }); b.append(el("b", "", i.name), el("span", "", i.user || (i.passkeys ? "Passkey" : "No user name"))); li.append(b); u.append(li); }
    out.push(el("h1", "", "Fill in for " + host), u);
  }
  const row = el("div", "row"); row.append(btn("plain", "Open SayPlease", async () => { await send({ do: "window" }); window.close(); }));
  if (!s.locked) row.append(btn("plain", "Make a password", async () => { const r = await send({ do: "generate" }); m.replaceChildren(el("h1", "", "New password"), el("code", "", r.ok), btn("big", "Copy", async (e) => { await navigator.clipboard.writeText(r.ok); e.target.textContent = "Copied"; })); }));
  out.push(row); m.replaceChildren(...out);
}
start();
