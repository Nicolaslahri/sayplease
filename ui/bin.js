// The bin: what was removed, for 30 days.
import { call } from "./bridge.js";
import { h, btn, iconBtn, oops, toast, short, plain, many } from "./dom.js";
import { stock, deal } from "./brands.js";
import { confirmLine } from "./item.js";
import { shell } from "./page.js";
import { still, rectOf, ghost, lift, run, IN } from "./fx.js";

export async function bin(app) {
  const { items } = await call("bin");
  if (!items.length) return shell(app, "Bin", h("div", { class: "empty bin-empty" },
    h("div", { class: "bin-pocket", "aria-hidden": "true" }, h("i"), h("b")),
    h("h2", null, "Nothing in the bin"), h("p", null, "Removed things wait here for 30 days, so you can put them back.")));

  deal(items, true, 3);

  // The card leaves (up: put back, down: deleted); the ones below it close the gap.
  const gone = async (li, up) => {
    const list = li.parentNode, card = li.firstChild, r = rectOf(card);
    const flying = !still() && ghost(card, { left: 0, top: r.top, width: card.offsetWidth, height: card.offsetHeight });
    if (flying) Object.assign(flying.style, { left: rectOf(li).left + "px", rotate: getComputedStyle(card).rotate }); // the copy lies as crooked as the card did
    const was = new Map([...list.children].map((o) => [o.dataset.id, rectOf(o).top]));
    const at = [...list.children].indexOf(li);
    await app.go({ page: "bin" }, true);
    const rows = [...document.querySelectorAll(".binned li")];
    rows[Math.min(at, rows.length - 1)]?.querySelector("button").focus({ preventScroll: true });
    if (!flying) return;
    for (const o of rows) {
      const dy = was.get(o.dataset.id) - rectOf(o).top;
      if (dy) run(o, [{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 320, delay: up ? 180 : 240 }); // once the card is out of the way
    }
    lift(flying);
    run(flying, up
      ? [{ transform: "none" }, { transform: `translateY(${-(r.bottom + 30)}px)` }] // .ghost holds "translate" still
      : [{ transform: "none", clipPath: "inset(0 0 0 0)" }, { transform: `translateY(${r.height}px)`, clipPath: "inset(0 0 100% 0)" }],
      { duration: up ? 400 : 260, easing: up ? "cubic-bezier(.4, 0, .6, 1)" : IN }, () => flying.remove());
  };

  const left = (t) => Math.max(0, 30 - Math.floor((Date.now() / 1000 - t) / 86400));
  return shell(app, "Bin",
    h("p", { class: "muted" }, "Things here are deleted for good after 30 days."),
    h("ul", { class: "binned" }, items.map((it) => {
      const trash = iconBtn("trash", "Delete for good: " + plain(it.name), { onclick: () => {
        if (li.querySelector(".confirm")) return;
        const ask = confirmLine("Delete it for good? This cannot be undone.", "Delete for good",
          async () => { try { await call("erase", { id: it.id }); toast("Deleted for good.", { seconds: 3 }); await gone(li, false); } catch (e) { oops(e); } },
          () => { ask.remove(); trash.focus(); });
        li.append(ask);
      } });
      const back = btn("Put back", { class: "small-btn", "aria-label": "Put back: " + plain(it.name), onclick: async () => {
        try { await call("restore", { id: it.id }); await app.reload(); toast(`${short(plain(it.name))} is back.`); await gone(li, true); } catch (e) { oops(e); }
      } });
      const li = h("li", { "data-id": it.id }, stock(h("div", { class: "bin-card" },
        h("div", { class: "bin-words" }, h("span", { class: "bin-name" }, plain(it.name)), h("span", { class: "bin-days" }, `${many(left(it.removed), "day")} left`)),
        h("div", { class: "bin-acts" }, back, trash)), it));
      return li;
    })));
}
