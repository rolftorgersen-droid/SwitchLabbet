"""
Lägger till eller uppdaterar programmets kort på programsidan rolfit.se/program/ (körs av GitHub Actions).

  python installer/web/program_card.py <index.html>

Läser installer/web/card.json:
  { "slug": "pcinfo", "name": "PcInfo", "icon": "pcinfo-icon.png", "description": "…" }

- Finns kortet redan (samma href="<slug>/") byts det ut, så att en ändrad beskrivning slår igenom.
- Annars läggs det in i bokstavsordning efter namnet.
- Resten av sidan lämnas orörd. Hittas inte listan avbryts ingenting – sidan lämnas som den är.

Avslutas med kod 0 och skriver "changed" eller "unchanged" på sista raden.
Samma skript som i de andra programmen (NetTester m.fl.): bara card.json skiljer.
Tillägg: valfritt fält "link" i card.json ändrar länktexten (standard: "Läs mer och ladda ner").
"""
import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

# Switchlabbet är ett onlineprogram: kortet ligger i onlinelistan (se program_sections.py).
LIST_RE = re.compile(r'(<ul class="program-list online-list">)(.*?)(\n?[ \t]*</ul>)', re.S)
ITEM_RE = re.compile(r'[ \t]*<li>\s*<a class="program-card".*?</li>[ \t]*\n?', re.S)
HREF_RE = re.compile(r'<a class="program-card" href="([^"]+)"')
NAME_RE = re.compile(r'<h2>(.*?)</h2>', re.S)


def card_html(c: dict) -> str:
    slug = c["slug"].strip().strip("/")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
        raise SystemExit(f"Ogiltigt slug i card.json: {slug!r}")
    e = lambda s: html.escape(s, quote=True)
    return (
        "      <li>\n"
        f'        <a class="program-card" href="{slug}/" data-version="{slug}/version.json">\n'
        f'          <img src="{slug}/{e(c["icon"])}" alt="" width="72" height="72">\n'
        f'          <h2>{e(c["name"])}</h2>\n'
        f'          <p>{e(c["description"])}</p>\n'
        '          <span class="program-version"></span>\n'
        f'          <span class="program-link">{e(c.get("link") or "Läs mer och ladda ner")} <span aria-hidden="true">→</span></span>\n'
        "        </a>\n"
        "      </li>\n"
    )


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    path = sys.argv[1]
    with open(os.path.join(HERE, "card.json"), encoding="utf-8") as f:
        card = json.load(f)
    with open(path, encoding="utf-8", newline="") as f:
        page = f.read()

    m = LIST_RE.search(page)
    if not m:
        print("::warning::Hittade inte onlinelistan på programsidan – kortet lades inte till.")
        print("unchanged")
        return

    body = m.group(2)
    items = ITEM_RE.findall(body)
    if body.strip() and "".join(items).strip() != body.strip():
        # Något annat än kort står i listan – ändra inte på måfå.
        print("::warning::Programlistan har ett oväntat innehåll – kortet lades inte till.")
        print("unchanged")
        return

    new = card_html(card)
    href = card["slug"].strip().strip("/") + "/"
    kept = [i if i.endswith("\n") else i + "\n" for i in items if (HREF_RE.search(i) or [None, ""])[1] != href]

    def name(item: str) -> str:
        n = NAME_RE.search(item)
        return html.unescape(n.group(1)).strip().casefold() if n else ""

    kept.append(new)
    kept.sort(key=name)
    new_body = "\n" + "".join(kept).rstrip("\n")
    updated = page[: m.start(2)] + new_body + page[m.end(2):]

    if updated == page:
        print("unchanged")
        return
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(updated)
    print("changed")


if __name__ == "__main__":
    main()
