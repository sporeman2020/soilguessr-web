// Site settings that aren't secret. A Google Maps key always ends up in the page, so protect it in
// Google Cloud instead: allow only https://soilguessr.com/* and https://www.soilguessr.com/* as websites,
// and only the "Maps Embed API". Embed views are free and unlimited, like brobro's.
window.SOILGUESSR_CONFIG = {
  // true once brobro.druvce.pro serves POST /api/connect/frame (docs/one-session-for-soilguessr.md): then its own pages
  // (games, leaderboards, profiles, rounds) show inside Soilguessr via /#bb/<route> instead of our copies
  brobroEmbed: false,
  // Soilguessr's own Google key: every Street View on soilguessr.com uses it, soil parties included (BroBro
  // only sends the spot). Never use BroBro's key (its /api/me googleMapsApiKey). This one is restricted to
  // soilguessr.com; www.soilguessr.com redirects there.
  googleMapsKey:"AIzaSyCa_L2QdzFMUYuNwRKdWSErohFDuMChETU",
};
