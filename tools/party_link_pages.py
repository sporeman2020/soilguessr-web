"""Write the party link's preview pages: p/<game>.html, one per Soilguessr game.

    python -I tools/party_link_pages.py

A party link is https://soilguessr.com/p/<game>.html#<code>. Group chats and social apps read the page's preview tags
(they never see the #code), so the link shows the game's picture (images/og/<game>.png) and name; opening it goes on
to the join page, /#join/<code>. Standard library only.
"""
import html
import os

SITE = "https://soilguessr.com"
GAMES = {
    "soil-classic": ("Soil Classic", "Street View, then place its soil on the texture triangle and pin where it is."),
    "soil-duel": ("Soil Duels", "Head to head on soil and place. Fall behind on a round and you lose health."),
    "soil-satellite": ("Satellite Soil", "Find the place from the soil map alone, seen from above."),
    "soil-voicememo": ("Streetview Voice Memos", "Describe a place out loud; the next player has to find it from your memo."),
    "soil-sentinel": ("Sentinel", "Follow a real ship from a little of its route and pin where it was."),
    "soil-wikirace": ("Wikipedia Duels", "Race from one Wikipedia page to another by clicking links."),
}

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Soilguessr">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{site}/images/og/{key}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="{site}/p/{key}.html">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{site}/images/og/{key}.png">
<link rel="icon" type="image/png" href="../favicon.png">
<script>
  // on to the join page with the party code (the part after #); no code: the home page
  var code = (location.hash.match(/^#([A-Za-z]{{3}})$/) || [])[1];
  location.replace("/" + (code ? "#join/" + code.toLowerCase() : ""));
</script>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1147;color:#fff;font:16px system-ui,sans-serif}}a{{color:#f4ad34}}</style>
</head>
<body>
<p>Joining {name}&hellip; <a href="/">Soilguessr</a></p>
</body>
</html>
"""


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    out = os.path.join(root, "p")
    os.makedirs(out, exist_ok=True)
    for key, (name, about) in GAMES.items():
        title = "Join my " + name + " game on Soilguessr"
        desc = about + " No account needed: tap to join."
        with open(os.path.join(out, key + ".html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(PAGE.format(title=html.escape(title), desc=html.escape(desc), name=html.escape(name), key=key, site=SITE))
    print(len(GAMES), "pages in", out)


if __name__ == "__main__":
    main()
