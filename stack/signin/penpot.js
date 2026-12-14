// konbi's sign-in for Penpot (README, "Penpot"). Loaded by Caddy before Penpot's own scripts
// (caddy/Caddyfile). Penpot has no page of its own to show here: on its sign-in screen this starts
// konbi's sign-in (OIDC, Authelia) by itself. Authelia's page refuses to be framed, so inside the
// webmail, when Authelia's session has ended, a button opens it in a tab and this page waits for it.
(function () {
  "use strict";
  var framed = window.top !== window;
  var KEY = "konbi-penpot-tries";
  var busy = false, waiting = null, panel = null;

  // Penpot 2.20 names its screens in the query (?screen=auth-login), older ones in the hash.
  function onSignInPage() { return /[?&]screen=auth-/.test(location.search) || /^#\/auth(\/|$|\?)/.test(location.hash); }

  // Tries in the last two minutes: a failing sign-in shows the button instead of looping.
  function tries() {
    var now = Date.now(), list = [];
    try { list = JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch (e) {}
    return list.filter(function (t) { return now - t < 120000; });
  }
  function noteTry() {
    var list = tries(); list.push(Date.now());
    try { sessionStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
  }

  function sessionThere() {
    return fetch("/konbi/session", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.ok; }, function () { return false; });
  }

  function start() {
    noteTry();
    show("wait");
    return fetch("/api/auth/oidc", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ provider: "oidc" })
    }).then(function (r) { return r.json(); }).then(function (d) {
      var to = d && (d.redirectUri || d["redirect-uri"]);
      if (!to) throw new Error("no redirect");
      location.href = to;
    }).catch(function () { busy = false; show("failed"); });
  }

  function check() {
    if (!onSignInPage()) { hide(); return; }
    if (busy || waiting) return;
    busy = true;
    if (tries().length >= 2) { busy = false; show("failed"); return; }
    if (!framed) { start(); return; }   // a tab of its own: Authelia's page can show
    sessionThere().then(function (ok) {
      if (ok) { start(); return; }
      busy = false;
      show("signin");
      if (!waiting) waiting = setInterval(function () {
        sessionThere().then(function (ok2) {
          if (ok2 && waiting) { clearInterval(waiting); waiting = null; busy = true; start(); }
        });
      }, 3000);
    });
  }

  // The tab opened from the button: once signed in, it closes itself and the frame carries on.
  if (!framed && window.name === "konbi-penpot-signin") {
    var done = setInterval(function () {
      if (/[?&]screen=/.test(location.search + location.hash) && !onSignInPage()) {
        clearInterval(done); try { window.close(); } catch (e) {}
      }
    }, 1000);
  }

  var css = "#konbi-penpot{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;" +
    "background:#18181a;color:#e8e9ea;font:15px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;padding:16px;text-align:center}" +
    "#konbi-penpot .box{display:flex;flex-direction:column;align-items:center;gap:14px;max-width:340px}" +
    "#konbi-penpot small{color:#8f9da3;font-size:13px}" +
    "#konbi-penpot button{border:0;border-radius:8px;background:#2563eb;color:#fff;font:inherit;font-weight:600;padding:10px 18px;cursor:pointer}" +
    "#konbi-penpot button:hover{background:#1d4ed8}" +
    "#konbi-penpot .spin{width:28px;height:28px;border-radius:50%;border:3px solid #33363b;border-top-color:#6b9bff;animation:konbi-spin .8s linear infinite}" +
    "@keyframes konbi-spin{to{transform:rotate(360deg)}}";

  function show(kind) {
    if (!document.body) { document.addEventListener("DOMContentLoaded", function () { show(kind); }, { once: true }); return; }
    if (!panel) {
      var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      panel = document.createElement("div"); panel.id = "konbi-penpot"; document.body.appendChild(panel);
    }
    panel.style.display = "flex";
    if (kind === "wait") {
      panel.innerHTML = '<div class="box"><div class="spin"></div><small>Connexion… / Signing in…</small></div>';
    } else {
      var text = kind === "signin"
        ? "Votre session a expiré.<br><small>Your session has ended.</small>"
        : "La connexion n’a pas abouti.<br><small>Signing in didn’t work.</small>";
      var after = kind === "signin"
        ? "<small>Revenez ensuite ici, Penpot s’ouvre seul.</small>"
        : "";
      panel.innerHTML = '<div class="box"><p style="margin:0">' + text + '</p><button type="button">Se connecter / Sign in</button>' + after + "</div>";
      panel.querySelector("button").onclick = function () {
        try { sessionStorage.removeItem(KEY); } catch (e) {}
        if (framed) window.open("/", "konbi-penpot-signin");
        else { busy = true; start(); }
      };
    }
  }
  function hide() { if (panel) panel.style.display = "none"; }

  // Penpot's sign-in screen is drawn only when there's no Penpot session: cover it from the start
  // on that page, then follow its routes.
  if (onSignInPage()) show("wait");
  window.addEventListener("hashchange", check);
  ["pushState", "replaceState"].forEach(function (name) {
    var orig = history[name];
    history[name] = function () { var r = orig.apply(this, arguments); setTimeout(check, 0); return r; };
  });
  document.addEventListener("DOMContentLoaded", function () {
    check();
    setInterval(check, 1500);   // Penpot changes route without always firing hashchange
  });
})();
