// Soilguessr's relay logins: a Cloudflare Worker (soilguessr-turn) that hands a Soilguessr page short-lived TURN
// relay servers, so players whose network can't connect browser to browser (most phone networks) still can.
//
// GET /ice   ->  { iceServers: [...] }   (logins valid for an hour)
//
// Only answers soilguessr.com, www.soilguessr.com and tightfit.soilguessr.com (Tightfit's online Mahjong): a browser on
// another site gets no logins. The TURN key's secret stays here, in the Worker's secret settings (TURN_KEY_ID,
// TURN_KEY_TOKEN); it is never in this file or the sites' code. Deployed with Cloudflare's API; this copy is the source
// of what runs there.
const ALLOWED = /^https:\/\/((www|tightfit)\.)?soilguessr\.com$/;
const TTL = 3600; // seconds a relay login works

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const ok = ALLOWED.test(origin);
    const cors = ok ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin", "Access-Control-Allow-Methods": "GET, OPTIONS" } : { "Vary": "Origin" };
    if (request.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: cors });
    const url = new URL(request.url);
    if (url.pathname !== "/ice" || request.method !== "GET") return new Response("Not found", { status: 404, headers: cors });
    if (!ok) return new Response(JSON.stringify({ error: "Only for soilguessr.com and tightfit.soilguessr.com" }), { status: 403, headers: { ...cors, "Content-Type": "application/json" } });
    const r = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + env.TURN_KEY_ID + "/credentials/generate-ice-servers", {
      method: "POST",
      headers: { "Authorization": "Bearer " + env.TURN_KEY_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TTL })
    });
    if (!r.ok) return new Response(JSON.stringify({ error: "No relay just now" }), { status: 502, headers: { ...cors, "Content-Type": "application/json" } });
    const d = await r.json();
    return new Response(JSON.stringify({ iceServers: d.iceServers, ttl: TTL }), {
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "private, max-age=600" }
    });
  }
};
