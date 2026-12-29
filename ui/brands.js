// The colour of a card. Nothing is loaded from any site: well known names have their own stock written here,
// every other name gets one from the box, always the same. The colours themselves stand at the top of style.css.
const BOX = ["cobalt", "sun", "berry", "mint", "plum", "apricot", "teal", "rose", "azure", "pistachio", "tomato", "sky", "pine", "lilac"]; // dark and light take turns
const FAMILY = { cobalt: "blue", azure: "blue", sky: "blue", teal: "green", pine: "green", mint: "green", pistachio: "green", berry: "red", tomato: "red", rose: "red", apricot: "warm", sun: "warm", plum: "violet", lilac: "violet" };
const KNOWN = {};
const put = (stock, names) => { for (const n of names.split(" ")) KNOWN[n] = stock; };
put("ink", "github apple vercel notion x twitter uber threads cursor tiktok medium nytimes ted");
put("cobalt", "google gmail zoom facebook meta samsung paypal coinbase messenger digitalocean trello linkedin bol coolblue");
put("azure", "booking microsoft live office outlook azure dropbox telegram skype sbi hdfcbank kbc ryanair decathlon ikea wordpress steam vimeo");
put("apricot", "cloudflare soundcloud ubuntu etsy ing swiggy zalando");
put("tomato", "netflix youtube pinterest reddit gitlab hetzner strava zomato airtel airbnb redbus adobe canva");
put("pine", "shopify whatsapp spotify evernote grab nvidia argenta starbucks delhaize upwork fiverr");
put("plum", "discord twitch slack figma yahoo teams phonepe roblox proximus wise");
put("berry", "instagram lyft myntra dribbble flickr angular npm axisbank icicibank");
put("sun", "amazon aws audible primevideo snapchat imdb bumble binance colruyt flipkart telenet");
put("teal", "openai docker framer combell godot proton stripe revolut paytm");
put("rose", "claude anthropic vinted");
const SECOND = new Set("co com org net gov ac edu gob or ne".split(" "));

// Only the name just before the ending counts: "google.evil.example" is not Google.
function owner(site) {
  let host = "";
  try { host = new URL(site).hostname; } catch { return ""; }
  if (/^[\d.]+$|:/.test(host)) return "";
  const parts = host.split(".").slice(0, -1);
  if (parts.length > 1 && SECOND.has(parts.at(-1))) parts.pop();
  return parts.at(-1) || "";
}
function seed(it) {
  let n = 7;
  for (const c of (it.name || "").trim().toLowerCase()) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return n;
}
const fixed = (it) => ({ card: "ink", note: "chalk" })[it.kind] || KNOWN[it.sites?.[0] ? owner(it.sites[0]) : (it.name || "").trim().toLowerCase().split(" ")[0]];
const own = (it) => fixed(it) || BOX[seed(it) % BOX.length];

// Two neighbours never wear the same colour, whatever the order. A card keeps its own colour unless the one above has it.
let worn = new Map();
export function deal(items, keep, apart = 1) { // apart: how many cards back a colour may not have been, for a short row
  const now = keep ? new Map(worn) : new Map();
  let above = null, last = []; // the few just dealt do not come again at once
  items.forEach((it, i) => {
    let c = keep && worn.get(it.id) || own(it);
    const below = items[i + 1] && fixed(items[i + 1]);
    const clash = (x) => x === above || (FAMILY[x] && FAMILY[x] === FAMILY[above]);
    if (last.slice(0, apart).includes(c) || (!fixed(it) && (clash(c) || c === below))) {
      const from = seed(it), rest = BOX.map((_, k) => BOX[(from + k * 3) % BOX.length]); // 3 and 14 share nothing: every colour comes by once
      c = rest.find((x) => !clash(x) && x !== below && !last.includes(x)) || rest.find((x) => x !== above && x !== below);
    }
    now.set(it.id, c);
    above = c;
    last = [c, ...last].slice(0, 5);
  });
  worn = now;
}
/** Puts a thing's colour on an element; --c is the card, --f what is printed on it. */
export function stock(el, it) {
  for (const c of [...el.classList]) if (c.startsWith("s-")) el.classList.remove(c);
  el.classList.add("s-" + (worn.get(it.id) || own(it)));
  return el;
}
