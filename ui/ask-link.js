// What the question says when a linked app asks: an app on another computer, see docs/LINK.md.
import { plain } from "./dom.js";

// say: the app's own words, in its bubble. way: where the card goes after Allow and after No.
const KINDS = {
  approve_code: {
    say: "May I sign in here?", ever: "Always for this login", way: ["back", "in"],
    promise: (a) => `SayPlease signs in and confirms this code. ${a} never sees your password.`,
    always: (a, also) => /^your trusted programs may sign in with this login/.test(also) ? `Always: ${a} and your trusted programs sign in with this login without asking.`
      : `Always: ${a} signs in with this login without asking.${also && ` Also: ${also}.`}`, undo: "You get a message each time and can take it back.",
    said: (a) => `${a} will not ask for this login again.`,
  },
  give: {
    say: "May I have this password?", ever: "Always for this one", way: ["out", "in"],
    must: (a) => `${a} receives this password and keeps it.`,
    always: (a) => `Always: ${a} gets this one again without asking.`, undo: "You can take it back in Settings, Linked apps.",
    said: (a) => `${a} will not ask for this one again.`,
  },
  keep: {
    say: "May I save this login?", ever: "Always for this app", way: ["in", "aside"], comes: "aside",
    promise: () => "SayPlease keeps it in your wallet. A login you have is never changed.",
    always: (a) => `Always: ${a} saves new logins without asking. It never changes one you have.`, undo: "You can take it back in Settings, Linked apps.",
    said: (a) => `${a} saves new logins without asking.`,
  },
};

/** null for a helper's question. */
export function linkAsk(q) {
  if (!Object.hasOwn(KINDS, q.kind)) return null;
  const k = KINDS[q.kind], app = plain(q.app || "This app"), who = plain(q.who);
  // Every line the engine sends is shown somewhere; only a password that is to be saved never is, whatever arrives.
  const facts = (Array.isArray(q.lines) ? q.lines : []).filter(([label]) => !(q.kind === "keep" && /password/i.test(label)));
  const take = (label) => { const i = facts.findIndex(([l]) => String(l).toLowerCase() === label); return i < 0 ? "" : plain(facts.splice(i, 1)[0][1]); };
  const code = q.kind === "approve_code" ? take("code") : "", user = take("user"), also = q.kind === "approve_code" ? take("“always” also means") : "";
  return {
    ...k, app, code, facts,
    name: take({ approve_code: "login", give: "password", keep: "name" }[q.kind]),
    user: user === "none" ? "" : user,
    why: take("why"), missing: take("in your wallet"),
    host: who.startsWith(app + " (") ? who.slice(app.length + 2).replace(/\)$/, "") : who === app ? "" : who,
    must: k.must?.(app), promise: k.promise?.(app), said: k.said(app),
    always: k.always(app, also) + " " + k.undo,
  };
}
