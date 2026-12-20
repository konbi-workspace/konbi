// konbi's sign-in page: the landing page's night, and its neon sign (konbi.cc's logo, paths as in the
// landing's neon.py). Loaded by Caddy next to Authelia's own script (caddy/Caddyfile). The sign is off until
// someone asks to sign in; a refused password switches it off again. Another brand gets its name in neon.
// Nothing here reads what is typed: only whether both fields are filled, and the sign-in's answer.
const TUBES = [["M32.89 26.82L32.22 27.61Q31.54 28.4 30.76 27.49L28.55 24.91Q27.77 24 26.99 24.91L24.78 27.49Q24 28.4 23.22 27.49L21.01 24.91Q20.23 24 19.45 24.91L17.24 27.49Q16.46 28.4 15.68 27.49L13.93 25.44Q12.69 24 11.75 25.65L7.21 33.62Q3 41 11.5 41L36.5 41Q45 41 40.79 33.62L30.24 15.11Q28.75 12.5 25.75 12.5L22.25 12.5Q19.25 12.5 17.76 15.11L14.29 21.2","blue",0.16],["M56 12.5V41M67 23L56 33M60.4 29L68 41","white",0.61],["M75 32a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z","white",0.67],["M102 23V41M102 30a7 7 0 0 1 14 0V41","white",0.74],["M126 12.5V41M126 32a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z","white",0.8],["M153 23V41M152.5 14.8a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0","white",0.86],["M162.5 40.7a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0","blue",1.01],["M187.36 25.64a9 9 0 1 0 0 12.72","blue",1.07],["M210.86 25.64a9 9 0 1 0 0 12.72","blue",1.12]];
const HOLD = 1600;                        // ms the sign gets to light before the page may leave
const SVG = "http://www.w3.org/2000/svg";
const here = new URL(".", import.meta.url);
const el = (tag, attrs = {}, ns) => {
  const e = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

const style = el("link", { rel: "stylesheet", href: new URL("theme.css", here).href });
document.head.append(style);
// Pages after the password (second factor, consent) belong to someone already in: lit.
const inside = /^\/(2fa|consent)/.test(location.pathname);
const sign = el("div", { id: "konbi-sign", class: "neon" + (inside ? " play" : "") });

function filters() {
  const svg = el("svg", { class: "neon-filters", width: "0", height: "0", "aria-hidden": "true" }, SVG);
  for (const [id, blur] of [["neon-near", "1.3"], ["neon-far", "4.2"]]) {
    const f = el("filter", { id, filterUnits: "userSpaceOnUse", x: "-30", y: "-30", width: "280", height: "120" }, SVG);
    f.append(el("feGaussianBlur", { stdDeviation: blur }, SVG));
    svg.append(f);
  }
  return svg;
}
function tubes(wet) {
  const attrs = { class: "tubes" + (wet ? " wet" : ""), viewBox: "-6 4 225 46" };
  const svg = el("svg", wet ? { ...attrs, "aria-hidden": "true" } : { ...attrs, role: "img", "aria-label": "konbi.cc" }, SVG);
  TUBES.forEach(([d, colour, start], i) => {
    const g = el("g", { class: `tube ${colour} ${i === 0 ? "mountain" : i === 3 ? "flicker" : "letter"}` }, SVG);
    g.style.setProperty("--t", `${start}s`);
    const lit = el("g", { class: "lit" }, SVG);
    for (const layer of ["halo", "glow", "glass", "core"]) lit.append(el("path", { class: layer, pathLength: "1", d }, SVG));
    g.append(el("path", { class: "off", d }, SVG), lit);
    svg.append(g);
  });
  return svg;
}

const brand = await fetch(new URL("brand", here)).then((r) => (r.ok ? r.text() : "konbi")).catch(() => "konbi");
const spill = el("span", { class: "spill", "aria-hidden": "true" });
if (brand === "konbi") sign.append(spill, filters(), tubes(false), tubes(true));
else {
  const name = el("p", { class: "name" });
  name.textContent = brand;
  sign.append(spill, name);
}
document.body.prepend(sign);

// The tab says whose page this is.
const retitle = () => { if (document.title !== brand) document.title = brand; };
new MutationObserver(retitle).observe(document.head, { subtree: true, childList: true, characterData: true });
retitle();

const light = () => sign.classList.add("play");
const dark = () => sign.classList.remove("play");

// Asking to sign in lights the sign, then the page's own button does its work.
let waiting = false, through = false;
const filled = () => ["username-textfield", "password-textfield"].every((id) => document.getElementById(id)?.value);
function ask(event) {
  if (through) return;
  const button = document.getElementById("sign-in-button");
  if (!button || !filled()) return;           // the page says itself what is missing
  event.preventDefault();
  event.stopImmediatePropagation();
  if (waiting) return;
  waiting = true;
  light();
  setTimeout(() => { waiting = false; through = true; try { button.click(); } finally { through = false; } }, HOLD);
}
document.addEventListener("click", (e) => { if (e.target.closest?.("#sign-in-button")) ask(e); }, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing && ["username-textfield", "password-textfield"].includes(e.target.id)) ask(e);
}, true);

// Refused (wrong password, too many tries, no answer): the sign goes out.
const open = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url, ...rest) {
  if (/\/api\/firstfactor$/.test(String(url))) {
    this.addEventListener("loadend", () => {
      let ok = false;
      try { ok = this.status === 200 && (typeof this.response === "object" ? this.response : JSON.parse(this.responseText)).status === "OK"; } catch {}
      if (!ok) dark();
    });
  }
  return open.call(this, method, url, ...rest);
};
// Signing out switches it off.
setInterval(() => { if (/^\/logout/.test(location.pathname)) dark(); }, 500);
