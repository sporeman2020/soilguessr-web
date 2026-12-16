# Signing into Soilguessr with BroBro accounts

Hey Druv, this is what Soilguessr needs from brobro.druvce.pro so people can log in on soilguessr.com with their BroBro username and password. Accounts and passwords stay in your database. Soilguessr only gets back a token and the player's public profile.

The plan: Soilguessr's login form sends the username and password to your `/api/login`. You return a **token** (not a cookie). Soilguessr then sends that token to `/api/me` to find out who's signed in.

We use a token because a brobro cookie would be third-party on soilguessr.com, and Safari, Firefox and newer Chrome block those.

---

## 1. Allow Soilguessr to call your API (CORS)

Allow only these origins:

```
https://soilguessr.com
https://www.soilguessr.com
https://sporeman2020.github.io
```

On `/api/login`, `/api/me` and `/api/logout`:

- **Preflight `OPTIONS`**, when the `Origin` header is on the list, reply `204` with:
  ```
  Access-Control-Allow-Origin: <the exact Origin from the request>
  Access-Control-Allow-Methods: GET, POST, OPTIONS
  Access-Control-Allow-Headers: Content-Type, Authorization
  Access-Control-Max-Age: 600
  Vary: Origin
  ```
- **Actual `GET`/`POST`**: send the same `Access-Control-Allow-Origin` and `Vary: Origin` headers on every response, errors included. Otherwise the browser hides your error message from our page.
- **Origin not on the list**: send no `Access-Control-*` headers at all.
- **Don't** use `*`.
- **Don't** send `Access-Control-Allow-Credentials`, because no cookies are involved.

Your own site's login keeps working exactly as it does now.

## 2. `POST /api/login` returns a token for Soilguessr

Request:

```http
POST /api/login
Content-Type: application/json

{ "username": "sean", "password": "…", "client": "soilguessr" }
```

When `client` is `"soilguessr"`, return a token in the body instead of (or as well as) setting your session cookie.

**200 OK**

```json
{
  "token": "bb_4f9c…",
  "expiresAt": "2027-01-23T18:00:00Z",
  "user": {
    "id": "u_123",
    "username": "sean",
    "displayName": "Sean",
    "avatarUrl": "https://brobro.druvce.pro/avatars/u_123.png"
  }
}
```

**Errors**

| Status | Body | When |
|---|---|---|
| 400 | `{"error":"bad_request"}` | missing username or password |
| 401 | `{"error":"invalid_credentials"}` | wrong username *or* password (same message for both) |
| 429 | `{"error":"rate_limited","retryAfter":60}` | too many attempts |

## 3. `GET /api/me` says who a token belongs to

```http
GET /api/me
Authorization: Bearer bb_4f9c…
```

- **Valid token:** `200` with the same `user` object as above.
- **Missing, expired or revoked token:** `401 {"error":"invalid_token"}`.

## 4. `POST /api/logout` ends the session

```http
POST /api/logout
Authorization: Bearer bb_4f9c…
```

Revoke the token and reply `204`. An already-dead token also gets `204`.

## 5. How the tokens should work

- **Random and opaque:** generate at least 32 random bytes, encoded as hex or base64url, with a `bb_` prefix so it's easy to spot. No JWT needed.
- **Hashed at rest:** store only a SHA-256 hash of the token, plus `userId`, `client`, `createdAt` and `expiresAt`. Then a leaked database can't be used to log in.
- **Lifetime:** 30 days. Optionally extend it whenever `/api/me` is called.
- **Scope:** a Soilguessr token only works on `/api/me` and `/api/logout`. It can't change passwords, emails or anything else on BroBro.
- **Password changes:** when a password changes, revoke all of that user's tokens.

## 6. Security checklist

- [ ] Rate-limit `/api/login`, e.g. 10 attempts per 15 minutes per IP and per username.
- [ ] Never log request bodies on `/api/login`, so passwords don't end up in logs.
- [ ] Never return a password hash, email or anything private in `user`.
- [ ] HTTPS only. Cloudflare already covers this.
- [ ] Only the three origins above get CORS headers.

## 7. Test it with curl

```bash
# preflight: should show Access-Control-Allow-Origin: https://soilguessr.com
curl -i -X OPTIONS https://brobro.druvce.pro/api/login \
  -H "Origin: https://soilguessr.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"

# login: should return a token
curl -i -X POST https://brobro.druvce.pro/api/login \
  -H "Origin: https://soilguessr.com" -H "Content-Type: application/json" \
  -d '{"username":"YOUR_USER","password":"YOUR_PASS","client":"soilguessr"}'

# who am I
curl -i https://brobro.druvce.pro/api/me \
  -H "Origin: https://soilguessr.com" -H "Authorization: Bearer bb_PASTE_TOKEN"

# preflight from a site that isn't on the list: no Access-Control-* headers
curl -i -X OPTIONS https://brobro.druvce.pro/api/login \
  -H "Origin: https://evil.example" -H "Access-Control-Request-Method: POST"
```

---

## For reference: what Soilguessr's side does

```js
const API = "https://brobro.druvce.pro";

async function login(username, password) {
  const r = await fetch(API + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, client: "soilguessr" })
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "login_failed");
  localStorage.setItem("soilguessr-token", body.token);
  return body.user;
}

async function me() {
  const token = localStorage.getItem("soilguessr-token");
  if (!token) return null;
  const r = await fetch(API + "/api/me", { headers: { Authorization: "Bearer " + token } });
  if (r.status === 401) { localStorage.removeItem("soilguessr-token"); return null; }
  return r.ok ? r.json() : null;
}
```

Soilguessr never stores the password. It keeps the token in the browser and the user's `id` alongside its game history.
