// Talks to the engine through the window (QWebChannel). Opened in a normal browser it answers from ui/mock.js, for design work only.
const wait = new Map(); let n = 0, channel = null;
const ready = new Promise((ok) => {
  if (window.QWebChannel && window.qt) new window.QWebChannel(window.qt.webChannelTransport, (c) => {
    channel = c.objects.sayplease;
    channel.answer.connect((i, line) => { const w = wait.get(i); if (!w) return; wait.delete(i); const d = JSON.parse(line); "no" in d ? w[1](d) : w[0](d.ok); });
    ok();
  });
  else import("./mock.js").then((m) => { channel = m.default; ok(); });
});
export async function call(name, args = {}) {
  await ready;
  if (channel.mock) return channel.mock(name, args);
  return new Promise((ok, no) => { wait.set(++n, [ok, (d) => no({ code: d.no, why: d.why })]); channel.ask(n, JSON.stringify({ do: name, ...args })); });
}
export async function shown() { await ready; channel.ready?.(); }
export async function used() { channel?.used?.(); }
window.sayplease = { call };
