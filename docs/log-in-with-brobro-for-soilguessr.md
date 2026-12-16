# Log in to Soilguessr with BroBro

Thanks for the plan. We kept most of it: tokens, 30-day expiry, logout and the short list of allowed sites. One thing changed: **people never type their BroBro password on Soilguessr.** You get a "Log in with BroBro" button instead, like "Sign in with Google". Anyone already logged in to BroBro gets logged in to Soilguessr automatically.

This isn't live on brobro.druvce.pro yet. We'll tell you when it is.

## Sort this out first: your address

BroBro only sends people back to these exact addresses:

```
https://soilguessr.com/
https://www.soilguessr.com/
```

When we checked on 17 December 2026, `https://soilguessr.com` redirected to `https://soilguessr.webflow.io`, and `https://www.soilguessr.com` didn't load. The login won't work like that, because the page people end up on isn't on the list.

Please do one of these:

- **Best:** make the site open at `https://soilguessr.com` without redirecting. In Webflow that means connecting it as a custom domain.
- **Or:** tell us the exact address people will play on, and we'll add it.

We left out `sporeman2020.github.io`, because every project on that GitHub account shares the same address. If you need an address for testing, tell us which one.

## How it works

1. Your page sends the browser to `https://brobro.druvce.pro/connect`.
2. BroBro checks who is logged in. The first time, it asks "Log in to Soilguessr as sam?".
3. BroBro sends the browser back to your home page with `?code=…&state=…`.
4. Your page swaps the code for a token and keeps the token.

There are two ways to start it:

| | Logged in to BroBro | Not logged in to BroBro |
|---|---|---|
| **Automatic**, when your page opens | Logged in straight away (asked the first time) | Comes back as a guest, with no login form |
| **Button** | The same | Sees BroBro's login form, then comes back |

## The code

Put this in your page. It's plain JavaScript and needs no libraries. We tested it on a small page standing in for Soilguessr, not on your site.

```js
const BROBRO = "https://brobro.druvce.pro";
const BACK = location.origin + "/"; // must be one of the addresses BroBro allows
const KEY = "soilguessr-token";
const QUIET = "soilguessr-no-auto"; // don't try the automatic login before this time
const DAY = 24 * 60 * 60 * 1000;

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const quietFor = (ms) => localStorage.setItem(QUIET, Date.now() + ms);

// Sends the browser to BroBro. auto = true never shows a login form.
async function goToBroBro(auto) {
  const state = random();
  const verifier = random();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  sessionStorage.setItem("bb-login", JSON.stringify({ state, verifier }));
  const q = new URLSearchParams({
    client_id: "soilguessr",
    redirect_uri: BACK,
    state,
    code_challenge: b64url(new Uint8Array(hash)),
  });
  if (auto) q.set("auto", "1");
  location.assign(`${BROBRO}/connect?${q}`);
}

// Coming back from BroBro: swap the code for a token. Returns the user or null.
async function finishLogin() {
  const q = new URLSearchParams(location.search);
  const saved = JSON.parse(sessionStorage.getItem("bb-login") || "null");
  if (!q.get("state") || !(q.get("code") || q.get("error"))) return null;
  sessionStorage.removeItem("bb-login");
  history.replaceState(null, "", location.pathname + location.hash); // tidy the address bar
  if (!saved || saved.state !== q.get("state")) return null; // not something this tab asked for
  if (q.get("error")) {
    // Not logged in to BroBro: try again tomorrow. Said "Not now": leave them alone for 30 days.
    quietFor(q.get("error") === "access_denied" ? 30 * DAY : DAY);
    return null;
  }
  const r = await fetch(`${BROBRO}/api/connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: "soilguessr", redirect_uri: BACK, code: q.get("code"), code_verifier: saved.verifier }),
  });
  if (!r.ok) return null;
  const { token, user } = await r.json();
  localStorage.setItem(KEY, token);
  localStorage.removeItem(QUIET);
  return user;
}

// Who is logged in, from the token we kept.
async function currentUser() {
  const token = localStorage.getItem(KEY);
  if (!token) return null;
  const r = await fetch(`${BROBRO}/api/connect/me`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) localStorage.removeItem(KEY);
  return r.ok ? (await r.json()).user : null;
}

// Call this once when the page loads. Returns the user, or null for a guest.
async function startLogin() {
  try {
    const user = (await finishLogin()) || (await currentUser());
    if (user) return user;
    if (localStorage.getItem(KEY)) return null; // BroBro had a hiccup: keep the token for next time
    if (Date.now() < Number(localStorage.getItem(QUIET) || 0)) return null;
    if (sessionStorage.getItem("bb-tried") || window.top !== window) return null;
    sessionStorage.setItem("bb-tried", "1"); // once per tab, so nobody goes round in circles
    const up = await fetch(`${BROBRO}/api/connect/up`, { signal: AbortSignal.timeout(2000) });
    if (up.ok) await goToBroBro(true);
  } catch { /* BroBro can't be reached: carry on as a guest */ }
  return null;
}

// The "Log in with BroBro" button.
const logIn = () => goToBroBro(false);

async function logOut() {
  const token = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  quietFor(365 * DAY); // otherwise they would be logged straight back in
  if (token) await fetch(`${BROBRO}/api/connect/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}
```

Then use it like this:

```html
<button id="login" hidden>Log in with BroBro</button>
<button id="logout" hidden>Log out</button>
<span id="player"></span>
```

```js
const el = (id) => document.getElementById(id);

startLogin().then((user) => {
  el("login").hidden = !!user;
  el("logout").hidden = !user;
  el("player").textContent = user ? user.username : "";
});

el("login").addEventListener("click", () => logIn());
el("logout").addEventListener("click", async () => { await logOut(); location.reload(); });
```

Good to know:

- **Run it on your home page**, because that's where people are sent back to.
- **If the game sits in an iframe**, put this on the outer page. BroBro won't open inside an iframe.
- **Call `startLogin()` before starting a game**, because it may send the browser away for a moment.
- **Show usernames with `textContent`**, not `innerHTML`.
- **Keep the `up` check.** It stops your visitors landing on an error page when BroBro is down.

## The calls, for reference

All of these are on `https://brobro.druvce.pro`. Don't send cookies (`credentials: "include"`).

### `GET /connect` (send the browser here, don't use `fetch`)

| Part | Value |
|---|---|
| `client_id` | `soilguessr` |
| `redirect_uri` | one of the addresses above, exactly, including the last `/` |
| `state` | a random code you make, 16 to 200 characters (letters, numbers, `-`, `_`) |
| `code_challenge` | SHA-256 of your random `code_verifier`, as base64url |
| `auto` | `1` for the automatic way; leave it out for the button |

People come back with `code` and `state`, or with `error` and `state`:

| `error` | Meaning |
|---|---|
| `login_required` | not logged in to BroBro (automatic only) |
| `access_denied` | they chose "Not now" |
| `rate_limited` | too many logins; try again in an hour |

### `POST /api/connect/token`

Send JSON with `client_id`, `redirect_uri`, `code` and `code_verifier`. A code works once, for 60 seconds.

```json
{
  "token": "bb_…",
  "expiresAt": "2027-01-16T18:00:00.000Z",
  "user": {
    "id": "3f0c…",
    "username": "sam",
    "avatarUrl": "https://brobro.druvce.pro/connect/pictures/3f0c….jpg?v=1"
  }
}
```

Errors: `400 {"error":"invalid_code"}` and `429 {"error":"rate_limited"}`.

### `GET /api/connect/me`

Send `Authorization: Bearer bb_…`. You get `200 {"user":{…}}`, with the same details as above, or `401 {"error":"invalid_token"}`.

### `POST /api/connect/logout`

Send the same `Authorization` header. You always get `204`.

### `GET /api/connect/up`

`200` when BroBro is running.

## What's different from your plan

- The calls are under `/api/connect/…`. `/api/login` and `/api/me` stay private to BroBro.
- There's no `displayName`, because BroBro only has usernames.
- `avatarUrl` is `null` for players without a picture.
- `/api/connect/me` returns `{"user": {…}}`, not the bare user.
- Use `id` to recognise a player. Usernames can change.

## What ends a login

- A token lasts 30 days. After that, the automatic login gets a new one.
- Changing their BroBro password, or having their account deleted, ends it at once.
- Logging out of BroBro does **not** log them out of Soilguessr.

If you ever save scores on a server of your own, send it the token and have it call `/api/connect/me`. Don't trust an `id` sent by the browser.
