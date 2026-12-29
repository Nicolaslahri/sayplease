// Linked apps: apps on other computers that may ask this wallet (docs/LINK.md). What the question says for them stands in ask-link.js.
import { call } from "./bridge.js";
import { h, fill, btn, oops, toast, ago, later, plain } from "./dom.js";
import { confirmLine } from "./item.js";
import { shell } from "./page.js";
import { outList, seal } from "./settings.js";
import { run, rise, still, OUT } from "./fx.js";

const host = (a) => plain(String(a).replace(/^https:\/\//, ""));

// The address and the code the app shows. alone: nothing is linked yet, so the form stands open.
function linkForm(done, alone) {
  const box = h("div", { class: "linkbox" });
  const closed = btn("Link an app", { class: "primary", onclick: () => { open(); box.scrollIntoView({ block: "nearest" }); rise(box.firstChild); address.input.focus({ preventScroll: true }); } }, "plus");
  const shut = () => { fill(box, closed); closed.focus(); };
  const part = (id, label, props, hint) => {
    const input = h("input", { id, type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-describedby": id + "-error", ...props,
      oninput: () => { input.removeAttribute("aria-invalid"); error.textContent = general.textContent = ""; } });
    const error = h("p", { class: "error", role: "alert", id: id + "-error" });
    return { input, error, el: h("div", { class: "control" }, h("label", { for: id }, label), input, hint && h("small", { class: "muted" }, hint), error) };
  };
  const general = h("p", { class: "error", role: "alert" });
  let address;
  function open() {
    address = part("link-address", "Address of the app", { inputmode: "url", placeholder: "https://office.home.example", autofocus: alone });
    const code = part("link-code", "Code", { class: "mono linkcode" }, "The app shows it. It works for 10 minutes.");
    const go = btn("Link", { type: "submit", class: "primary" });
    const wrong = (at, why) => { at.error.textContent = why; at.input.setAttribute("aria-invalid", "true"); at.input.focus(); };
    fill(box, h("form", { class: "edit", novalidate: true, onkeydown: (e) => { if (e.key === "Escape" && !alone) { e.preventDefault(); e.stopPropagation(); shut(); } }, onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      general.textContent = "";
      for (const p of [address, code]) { p.error.textContent = ""; p.input.removeAttribute("aria-invalid"); }
      let url = address.input.value.trim();
      if (!url) return wrong(address, "Type the address of the app.");
      if (!url.includes("://")) url = "https://" + url;
      if (!/^https:\/\//i.test(url)) return wrong(address, "The address must start with https://.");
      if (!code.input.value.trim()) return wrong(code, "Type the code the app shows.");
      go.disabled = true; go.lastChild.textContent = "Linking";
      try { await call("link_add", { address: url, code: code.input.value.trim() }); done(); }
      catch (err) {
        go.disabled = false; go.lastChild.textContent = "Link";
        const why = err.why || "That did not work.", about = err.code || why;
        if (/code/i.test(about)) wrong(code, why);
        else if (/address/i.test(about)) wrong(address, why);
        else general.textContent = why;
      }
    } }, h("div", { class: "sheet typed" }, address.el, code.el, general),
      h("div", { class: "line end" }, !alone && btn("Cancel", { onclick: shut }), go)));
  }
  if (alone) open(); else fill(box, closed);
  return box;
}

function linked(it, again) {
  const name = plain(it.name);
  const remove = btn("Remove", { class: "quiet small-btn", "aria-label": "Remove " + name, onclick: () => {
    if (sheet.querySelector(".confirm")) return;
    const ask = confirmLine(`Remove ${name}? It can't ask you anything any more. What it already received, it keeps.`, "Remove",
      async () => {
        try { await call("link_remove", { id: it.id }); } catch (e) { return oops(e); }
        const gone = () => again(`${name} is removed.`);
        sheet.inert = true;
        if (still()) return gone();
        run(sheet, [{ height: sheet.offsetHeight + "px" }, { height: "0px", paddingBlock: 0, marginBottom: "-16px" }], { duration: 280, easing: OUT }, () => { sheet.remove(); gone(); });
      }, () => { ask.remove(); remove.focus(); });
    head.after(ask);
  } });
  const head = h("div", { class: "link-top" }, seal(name),
    h("div", { class: "who" }, h("h2", null, name), h("p", { class: "sub" }, host(it.address)),
      h("p", { class: "sub" }, `Linked ${later(ago(it.since))}. ${it.used ? "Last used " + later(ago(it.used)) : "Not used yet"}.`)), remove);
  const sheet = h("section", { class: "sheet linked-app" }, head,
    it.ended ? h("p", { class: "refused" }, `${name} ended the link. Remove it, then link it again.`)
      : h("div", { class: "sublist" }, h("h3", { tabindex: "-1" }, "Without asking"),
        outList("", (it.may || []).map((m) => ({ name: plain(m.label), take: () => call("link_revoke", { id: it.id, what: m.what }), done: `${name} has to ask again.` })), "Nothing yet. When it asks, choose “Always”, and it won’t ask for that again.", "Ask again")));
  return sheet;
}

export async function links(app) {
  const { items } = await call("links");
  const again = async (said, added) => {
    await app.go({ page: "links" }, true);
    toast(said);
    if (added) rise([...document.querySelectorAll(".linked-app")].at(-1));
  };
  const page = shell(app, "Linked apps",
    h("p", { class: "muted" }, "An app on another computer can ask SayPlease for a login. You say yes or no."),
    items.map((it) => linked(it, again)),
    linkForm(() => again("The app is linked.", true), !items.length));
  page.classList.add("links");
  return page;
}
