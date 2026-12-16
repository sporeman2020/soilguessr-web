// Log in with BroBro: the only login on Soilguessr, and every page on soilguessr.com needs it (js/route.js).
// It uses BroBro's existing /connect flow (Druv's client code from log-in-with-brobro-for-soilguessr.md)
// and keeps the token only when the account is the admin's BroBro account (ADMINS below).
// BroBro only sends people back to https://soilguessr.com/ or https://www.soilguessr.com/, so this only works there.
(function () {
  const BROBRO = "https://brobro.druvce.pro";
  const BACK = location.origin + "/"; // must be one of the addresses BroBro allows
  const KEY = "soilguessr-token";
  const USER = "soilguessr-user"; // last known {id, username, avatarUrl}, for drawing the nav bar quickly
  const ADMINS = ["sean"]; // BroBro usernames allowed to log in here
  const isAdmin = (u) => !!(u && typeof u.username === "string" && ADMINS.includes(u.username.toLowerCase()));

  const store = {
    get: (s, k) => { try { return s.getItem(k); } catch (e) { return null; } },
    set: (s, k, v) => { try { s.setItem(k, v); } catch (e) {} },
    del: (s, k) => { try { s.removeItem(k); } catch (e) {} },
  };
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
  const remember = (user) => { if (user) store.set(localStorage, USER, JSON.stringify(user)); return user; };
  const forget = () => { store.del(localStorage, KEY); store.del(localStorage, USER); };
  const revoke = (token) => fetch(`${BROBRO}/api/connect/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});

  const allowed = /^(www\.)?soilguessr\.com$/.test(location.hostname);

  // Sends the browser to BroBro's /connect page. Only ever from the admin pressing the button.
  async function goToBroBro() {
    const state = random();
    const verifier = random();
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    store.set(sessionStorage, "bb-login", JSON.stringify({ state, verifier }));
    const q = new URLSearchParams({ client_id: "soilguessr", redirect_uri: BACK, state, code_challenge: b64url(new Uint8Array(hash)) });
    location.assign(`${BROBRO}/connect?${q}`);
  }

  // Coming back from BroBro: swap the code for a token, and keep it only for the admin.
  // Resolves the user, null (nothing to finish, or cancelled), or rejects with Error("not_admin").
  async function finishLogin() {
    const q = new URLSearchParams(location.search);
    const saved = JSON.parse(store.get(sessionStorage, "bb-login") || "null");
    if (!q.get("state") || !(q.get("code") || q.get("error"))) return null;
    store.del(sessionStorage, "bb-login");
    history.replaceState(null, "", location.pathname + location.hash); // tidy the address bar
    if (!saved || saved.state !== q.get("state") || q.get("error")) return null;
    const r = await fetch(`${BROBRO}/api/connect/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: "soilguessr", redirect_uri: BACK, code: q.get("code"), code_verifier: saved.verifier }),
    });
    if (!r.ok) return null;
    const { token, user } = await r.json();
    if (!isAdmin(user)) { await revoke(token); throw new Error("not_admin"); }
    store.set(localStorage, KEY, token);
    return remember(user);
  }

  // Who is logged in, from the token we kept. A token for anyone but the admin is dropped.
  async function currentUser() {
    const token = store.get(localStorage, KEY);
    if (!token) return null;
    const r = await fetch(`${BROBRO}/api/connect/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 401) { forget(); return null; }
    if (!r.ok) return null;
    const user = (await r.json()).user;
    if (!isAdmin(user)) { forget(); await revoke(token); return null; }
    return remember(user);
  }

  // Call once when the admin login page loads: finishes a login coming back from BroBro, or finds the saved one.
  // Never sends anyone to BroBro by itself.
  async function startLogin() {
    const user = await finishLogin();
    if (user) return user;
    try { return await currentUser(); } catch (e) { return null; }
  }

  async function logOut() {
    const token = store.get(localStorage, KEY);
    forget();
    if (token) await revoke(token);
  }

  // BroBro asks the admin to press Continue again when Soilguessr's access grew (one-session-for-soilguessr.md):
  // a 401 with "Log in with BroBro again…". Then go through /connect once per tab, never in a loop.
  function again(status, error) {
    if (status !== 401 || !/again/i.test(String(error || "")) || !store.get(localStorage, KEY)) return false;
    if (store.get(sessionStorage, "bb-again")) return false;
    store.set(sessionStorage, "bb-again", "1");
    goToBroBro();
    return true;
  }

  window.BroBro = {
    allowed,
    startLogin,
    currentUser,
    isAdmin,
    again,
    logIn: goToBroBro,
    logOut,
    hasToken: () => !!store.get(localStorage, KEY),
    cachedUser: () => { try { const u = JSON.parse(store.get(localStorage, USER) || "null"); return isAdmin(u) ? u : null; } catch (e) { return null; } },
  };
})();
