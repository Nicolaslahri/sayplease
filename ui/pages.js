// Check-up, activity, settings, bringing logins over, Chrome and the bin.
import { call } from "./bridge.js";
import { h, fill, icon, btn, iconBtn, toggle, tile, oops, toast, ago, later, short, clock, plain, many } from "./dom.js";
import { back, confirmLine } from "./item.js";
import { strength, meter } from "./entry.js";

const shell = (app, title, ...kids) => h("article", { class: "page" }, back(app, ["Bin", "Chrome", "Bring logins over"].includes(title) ? { page: "settings" } : undefined), h("h1", { tabindex: "-1" }, title), kids);

async function health(app) {
  const r = await call("health");
  const byId = new Map(app.state.items.map((i) => [i.id, i]));
  const line = (id, note) => {
    const it = byId.get(id);
    return it && h("button", { type: "button", class: "row", onclick: () => app.go({ page: "item", id }) },
      tile(it), h("span", { class: "who" }, h("span", { class: "name" }, plain(it.name)), h("span", { class: "sub" }, note || plain(it.user || ""))), icon("next"));
  };
  const section = (title, why, rows) => rows.length > 0 && h("section", null, h("h2", null, title, h("span", { class: "count" }, String(rows.length))), h("p", { class: "muted small" }, why), rows);
  const reused = r.reused.flat();
  const clean = !r.weak.length && !reused.length && !r.old.length && !r.no_code.length;
  const word = r.score >= 90 ? "In very good shape." : r.score >= 70 ? "Good. A few things to fix." : r.score >= 40 ? "Some things need work." : "Needs work.";
  const bar = h("span", { class: "scorebar", "aria-hidden": "true" }, h("i"));
  bar.firstChild.style.width = r.score + "%";
  return shell(app, "Check-up",
    app.state.items.length
      ? h("div", { class: "score" }, h("p", null, h("strong", null, String(r.score)), h("span", { class: "muted" }, " out of 100")), bar, h("p", null, word))
      : h("p", { class: "muted" }, "Nothing to check yet."),
    clean && app.state.items.length > 0 && h("p", { class: "muted" }, "Nothing to fix."),
    section("Easy to guess", "Change these first.", r.weak.map((id) => line(id))),
    section("Used more than once", "If one site leaks it, the others are open too.", r.reused.flatMap((g) => g.map((id) => line(id, `Same as ${g.filter((x) => x !== id).map((x) => plain(byId.get(x)?.name)).join(", ")}`)))),
    section("Old", "Not changed for a long time.", r.old.map((id) => line(id, byId.get(id) && "Changed " + later(ago(byId.get(id).changed))))),
    section("Without a code", "Turn on codes at the site, then save the setup key here.", r.no_code.map((id) => line(id))));
}

function day(t) {
  const d = new Date(t * 1000), days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

async function activity(app) {
  const { rows } = await call("activity");
  const groups = new Map();
  for (const r of rows) { const d = day(r.t); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(r); }
  return shell(app, "Activity",
    !rows.length && h("p", { class: "muted" }, "Nothing has been used yet."),
    [...groups].map(([d, list]) => h("section", null, h("h2", null, d), h("ul", { class: "log" }, list.map((r) =>
      h("li", null,
        h("time", null, clock(r.t)),
        h("div", null,
          h("p", null, h("strong", null, r.who === "you" ? "You" : plain(r.who)), " ", plain(r.what)),
          r.name && h("p", null, plain(r.name)),
          r.site && h("p", { class: "muted small" }, plain(r.site)),
          !r.ok && h("p", { class: "refused" }, "Not allowed"))))))));
}

async function settings(app) {
  const [s, st] = await Promise.all([call("settings"), call("status")]);
  const set = async (part, undo) => { try { await call("set", part); } catch (e) { undo(); oops(e); } };
  const pick = (label, key, options) => {
    let now = s[key];
    const list = options.some(([v]) => v === now) ? options : [...options, [now, String(now)]];
    const sel = h("select", { id: "s-" + key, onchange: () => { const v = +sel.value; set({ [key]: v }, () => { sel.value = String(now); }).then(() => { now = +sel.value; }); } },
      list.map(([v, text]) => h("option", { value: String(v) }, text)));
    sel.value = String(now);
    return h("div", { class: "setting" }, h("label", { for: "s-" + key }, label), sel);
  };
  const sw = (label, key, hint) => toggle(label, s[key], (on, el) => set({ [key]: on }, () => { el.checked = !on; }), hint);
  const link = (label, hint, fn) => h("button", { type: "button", class: "step", onclick: fn }, h("span", null, h("strong", null, label), hint && h("small", null, hint)), icon("next"));

  const backupNote = h("small", null, st.backup ? "Last one: " + later(ago(st.backup)) : "No backup yet.");
  const backup = h("button", { type: "button", class: "step", onclick: async () => {
    try { const r = await call("backup"); backupNote.textContent = "Saved to " + r.path; } catch (e) { oops(e); }
  } }, h("span", null, h("strong", null, "Back up now"), backupNote), icon("copy"));

  return shell(app, "Settings",
    h("section", null, h("h2", null, "Locking"),
      pick("Lock after", "autolock_min", [[5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"], [240, "4 hours"], [0, "Never"]]),
      sw("Lock when the computer sleeps", "lock_on_sleep"),
      pick("Clear the clipboard after", "clip_s", [[10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [0, "Never"]])),
    h("section", null, h("h2", null, "Helpers and Chrome"),
      sw("Helpers may ask to sign in", "helpers_on", "Each time still needs your yes."),
      sw("Passkeys", "passkeys_on", "Save and use passkeys in Chrome."),
      sw("Offer to save new logins", "offer_save"),
      link("Chrome", st.chrome ? "Connected" : "Not connected yet", () => app.go({ page: "chrome" }))),
    h("section", null, h("h2", null, "Your wallet"),
      link("Bring logins over", "From Chrome or another wallet", () => app.go({ page: "import" })),
      link("Bin", "Removed things are kept for 30 days", () => app.go({ page: "bin" })),
      backup, changePassphrase()));
}

function changePassphrase() {
  const box = h("div");
  const closed = h("button", { type: "button", class: "step", onclick: () => openForm() },
    h("span", null, h("strong", null, "Change the passphrase")), icon("next"));
  const shut = () => { fill(box, closed); closed.focus(); };
  function openForm() {
    const part = (id, label) => { const i = h("input", { id, type: "password", autocomplete: "off" }); return [i, h("div", { class: "control" }, h("label", { for: id }, label), i)]; };
    const [a, aa] = part("old", "Passphrase now"), [b, bb] = part("new1", "New passphrase"), [c, cc] = part("new2", "New one again");
    const m = meter(), error = h("p", { class: "error", role: "alert" });
    b.addEventListener("input", () => { const s = strength(b.value); m.set(s.score, s.text); });
    const form = h("form", { class: "edit enter", onsubmit: async (e) => {
      e.preventDefault();
      if (b.value !== c.value) return (error.textContent = "The two new ones are not the same.");
      if (strength(b.value).score < 2) return (error.textContent = "Choose a longer one. It protects everything.");
      try { await call("change_passphrase", { old: a.value, new: b.value }); shut(); toast("Passphrase changed."); }
      catch (err) { error.textContent = err.why || "That did not work."; a.select(); a.focus(); }
    } }, h("h3", null, "Change the passphrase"), aa, bb, m, cc, error,
      h("div", { class: "line end" }, btn("Cancel", { onclick: shut }), btn("Change it", { type: "submit", class: "primary" })));
    fill(box, form);
    a.focus();
  }
  fill(box, closed);
  return box;
}

export function importFlow(app) {
  const box = h("div", { class: "import" });
  function intro(note) {
    fill(box,
      h("ol", { class: "steps" },
        h("li", null, "In Chrome, open Passwords, then Settings."),
        h("li", null, "Press “Download file” and save it."),
        h("li", null, "Pick that file here.")),
      note && h("p", { class: "muted", role: "status" }, note),
      btn("Pick the file", { class: "primary", onclick: async () => {
        try { const r = await call("import_pick"); r ? choose(r) : intro("No file was picked."); } catch (e) { oops(e); }
      } }));
  }
  const STATE = { new: "New", same: "Already here", other: "Different password here" };
  function choose(r) {
    const boxes = r.rows.map((row) => h("input", { type: "checkbox", checked: row.state !== "same", onchange: () => count() }));
    const go = btn("Add", { class: "primary", onclick: async () => {
      go.disabled = true;
      try {
        const done = await call("import_go", { pick: r.rows.filter((_, i) => boxes[i].checked).map((x) => x.i) });
        await app.reload();
        result(done);
      } catch (e) { go.disabled = false; oops(e); }
    } });
    const all = btn("Tick all", { class: "quiet", onclick: () => { const on = !boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = on; }); count(); } });
    function count() {
      const n = boxes.filter((b) => b.checked).length;
      go.lastChild.textContent = n ? "Add " + many(n, "thing") : "Nothing ticked";
      go.disabled = !n;
      all.lastChild.textContent = n === boxes.length ? "Untick all" : "Tick all";
    }
    const left = Object.entries(r.left || {});
    fill(box,
      h("div", { class: "line spread" }, h("p", null, `${many(r.rows.length, "thing")} from ${plain(r.source)}`), all),
      h("ul", { class: "picks" }, r.rows.map((row, i) => h("li", null, h("label", null, boxes[i],
        h("span", { class: "who" }, h("span", { class: "name" }, plain(row.name)), h("span", { class: "sub" }, plain(row.user || "")), h("span", { class: "sub" }, plain(row.site))),
        h("span", { class: "state " + row.state }, STATE[row.state] || "", row.odd ? h("span", null, "Check the address") : null))))),
      left.length > 0 && h("p", { class: "muted small" }, "Left out: ", left.map(([why, n]) => `${n} ${plain(why)}`).join(", "), "."),
      h("div", { class: "actions" }, h("div", { class: "line end" }, btn("Cancel", { onclick: () => intro() }), go)));
    count();
  }
  function result(done) {
    const title = h("h2", { tabindex: "-1", class: "big" }, "Added " + many(done.added, "thing") + ".");
    if (!done.file) { fill(box, title, h("p", null, "The file stays where it is, because programs may still need it. Helpers can ask for a key only after you switch that on for it.")); return void queueMicrotask(() => title.focus({ preventScroll: true })); }
    const rest = h("div", null,
      h("p", null, "Anyone on this computer can still read the file you picked:"),
      h("p", { class: "path mono" }, plain(done.file)),
      h("div", { class: "line" },
        btn("Delete the file", { class: "primary", onclick: async () => {
          try { await call("import_delete"); fill(rest, h("p", null, "The file is deleted.")); title.focus(); } catch (e) { oops(e); }
        } }, "trash"),
        btn("Keep it", { onclick: () => { fill(rest, h("p", null, "Kept. Delete it yourself when you are done.")); title.focus(); } })));
    fill(box, title, rest);
    queueMicrotask(() => title.focus({ preventScroll: true }));
  }
  intro();
  return box;
}

export async function chromeSteps() {
  let r = await call("chrome_setup");
  const status = h("p", { class: "status", role: "status" });
  const show = () => { const text = r.connected ? "Chrome is connected." : "Waiting for Chrome."; status.classList.toggle("on", r.connected); if (status.textContent !== text) status.textContent = text; };
  show();
  const box = h("div", null, status,
    h("ol", { class: "steps" },
      h("li", null, "In Chrome, type ", h("code", null, "chrome://extensions"), " in the address bar."),
      h("li", null, "Turn on “Developer mode”, top right."),
      h("li", null, "Press “Load unpacked” and pick this folder:", h("p", { class: "path mono" }, plain(r.folder)))),
    btn("Open the folder", { onclick: () => call("open_folder").catch(oops) }));
  let seen = false;
  const timer = setInterval(async () => {
    if (!box.isConnected) { if (seen) clearInterval(timer); return; }
    seen = true;
    try { r = await call("chrome_setup"); show(); } catch { clearInterval(timer); }
  }, 2000);
  return box;
}

async function bin(app) {
  const { items } = await call("bin");
  const again = () => app.go({ page: "bin" }, true);
  return shell(app, "Bin",
    h("p", { class: "muted" }, items.length ? "Things here are deleted for good after 30 days." : "The bin is empty."),
    h("ul", { class: "binlist" }, items.map((it) => {
      const li = h("li", null, tile(it), h("span", { class: "who" }, h("span", { class: "name" }, plain(it.name)), h("span", { class: "sub" }, "Removed " + later(ago(it.removed)))),
        btn("Put back", { onclick: async () => { try { await call("restore", { id: it.id }); await app.reload(); toast(`${short(plain(it.name))} is back.`); again(); } catch (e) { oops(e); } } }),
        iconBtn("trash", "Delete for good: " + plain(it.name), { onclick: () => {
          const ask = h("li", null, confirmLine(`Delete ${plain(it.name)} for good? This cannot be undone.`, "Delete for good",
            async () => { try { await call("erase", { id: it.id }); again(); } catch (e) { oops(e); } },
            () => ask.replaceWith(li)));
          li.replaceWith(ask);
        } }));
      return li;
    })));
}

export const pages = {
  health, activity, settings, bin,
  import: async (app) => shell(app, "Bring logins over", importFlow(app)),
  chrome: async (app) => shell(app, "Chrome", await chromeSteps()),
};
