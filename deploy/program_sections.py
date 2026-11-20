"""
Delar upp programsidan rolfit.se/program/ i två avsnitt (körs av GitHub Actions):

  1. Onlineprogram            – <ul class="program-list online-list">
  2. Nedladdningsbara program – <ul class="program-list">  (oförändrad klass)

  python deploy/program_sections.py <index.html>

- Körs flera gånger utan att något händer i onödan: finns avsnitten redan rörs bara kortplaceringen.
- Kort vars adress står i ONLINE flyttas till onlinelistan (och bort från nedladdningslistan).
- Nedladdningslistan behåller exakt klassen "program-list", så de andra programmens
  program_card.py (WebForge, PdfStudio m.fl.) fortsätter att lägga sina kort där.

Skriver "changed" eller "unchanged" på sista raden.
"""
import re
import sys

ONLINE = ["switchlabbet/"]   # adresser (href) till program som körs i webbläsaren
YEAR = "2026"

CSS = """
    .program-hero>p:not(.eyebrow){color:var(--muted);font-size:18px;line-height:1.6;margin:0}
    .program-hero p.program-jump{display:flex;flex-wrap:wrap;gap:12px;margin:28px 0 0;font-size:14px}
    .program-jump a{color:var(--text);border:1px solid var(--line);border-radius:7px;padding:11px 16px;font-size:14px;font-weight:600;transition:border-color .15s,color .15s}
    .program-jump a:hover{border-color:var(--accent);color:var(--accent)}
    .program-jump a span{color:var(--accent);margin-left:8px}
    .program-section{border-top:1px solid var(--line);padding-top:40px}
    .program-section .section-heading{margin-bottom:30px}
    .program-section h2{font-size:clamp(30px,4vw,41px)}
    .online-list .program-card{border-color:#2f5a55;background:linear-gradient(150deg,#13262b,var(--panel))}
    @media(max-width:640px){.program-hero>p:not(.eyebrow){font-size:16px}.program-section{padding-top:28px}.program-section .section-heading{display:block}.program-section .section-heading>p{margin-top:12px}}
"""

HERO = """    <section class="program-hero" aria-labelledby="program-title">
      <p class="eyebrow">PROGRAM FRÅN ROLFIT</p>
      <h1 id="program-title">Program att<br><span>använda.</span></h1>
      <p>Onlineprogrammen öppnar du direkt i webbläsaren – inget att installera. Windows-programmen laddar du ner och installerar en gång, och sedan visar de själva när en ny version finns.</p>
      <p class="program-jump"><a href="#online">Onlineprogram<span aria-hidden="true">↓</span></a><a href="#ladda-ner">Nedladdningsbara program<span aria-hidden="true">↓</span></a></p>
    </section>"""

ONLINE_SECTION = """    <section class="program-section" id="online" aria-labelledby="online-title">
      <div class="section-heading">
        <div><p class="eyebrow">I WEBBLÄSAREN · INGET ATT INSTALLERA</p><h2 id="online-title">Onlineprogram</h2></div>
        <p>Öppnas direkt på dator, surfplatta och mobil. Det du gör sparas i din egen webbläsare.</p>
      </div>
      <ul class="program-list online-list">
      </ul>
    </section>

"""

DOWNLOAD_HEAD = """    <section class="program-section" id="ladda-ner" aria-labelledby="download-title">
      <div class="section-heading">
        <div><p class="eyebrow">FÖR WINDOWS 10 OCH 11</p><h2 id="download-title">Nedladdningsbara program</h2></div>
        <p>Installeras en gång. Sedan visar programmen själva när en ny version finns och uppdaterar sig med ett klick.</p>
      </div>
"""

FOOTER = f"""  <footer class="wrap footer"><a class="brand" href="../">Rolf<span class="accent">IT</span><span class="brand-dot">.</span></a><p><a href="../integritet.html">Integritet &amp; cookies</a></p><span>© {YEAR} Torgersen · RolfIT</span></footer>
"""

DL_RE = re.compile(r'(<ul class="program-list">)(.*?)(\n?[ \t]*</ul>)', re.S)
ON_RE = re.compile(r'(<ul class="program-list online-list">)(.*?)(\n?[ \t]*</ul>)', re.S)
ITEM_RE = re.compile(r'[ \t]*<li>\s*<a class="program-card".*?</li>[ \t]*\n?', re.S)
HREF_RE = re.compile(r'<a class="program-card" href="([^"]+)"')
NAME_RE = re.compile(r'<h2>(.*?)</h2>', re.S)


def items(body):
    found = ITEM_RE.findall(body)
    if body.strip() and "".join(found).strip() != body.strip():
        raise SystemExit("::error::En programlista har oväntat innehåll – sidan lämnas orörd.")
    return [i if i.endswith("\n") else i + "\n" for i in found]


def name(item):
    m = NAME_RE.search(item)
    return m.group(1).strip().casefold() if m else ""


def restructure(page):
    if 'online-list' in page:
        return page
    if not DL_RE.search(page):
        raise SystemExit("::error::Hittade inte programlistan – sidan lämnas orörd.")
    page = page.replace("<title>Program för Windows · RolfIT</title>", "<title>Program · RolfIT</title>")
    page = re.sub(r'<meta name="description" content="[^"]*">',
                  '<meta name="description" content="Program från RolfIT: onlineprogram som körs direkt i webbläsaren och Windows-program att ladda ner.">', page, count=1)
    page = page.replace("  </style>", CSS.rstrip("\n") + "\n  </style>", 1)
    page = re.sub(r'[ \t]*<section class="program-hero".*?</section>', HERO, page, count=1, flags=re.S)
    # Avsnitt 2 börjar vid kommentaren "LÄGG TILL ETT NYTT PROGRAM" (eller listan om kommentaren saknas).
    start = page.find("    <!--\n      LÄGG TILL ETT NYTT PROGRAM")
    if start < 0:
        start = page.rfind("\n", 0, DL_RE.search(page).start()) + 1
    page = page[:start] + ONLINE_SECTION + DOWNLOAD_HEAD + page[start:]
    m = DL_RE.search(page)
    page = page[:m.end()] + "\n    </section>" + page[m.end():]
    if "<footer" not in page:
        page = page.replace("</main>\n", "</main>\n" + FOOTER, 1)
    return page


def move_online_cards(page):
    dl, on = DL_RE.search(page), ON_RE.search(page)
    dl_items, on_items = items(dl.group(2)), items(on.group(2))
    moving = [i for i in dl_items if (HREF_RE.search(i) or [None, ""])[1] in ONLINE]
    if not moving:
        return page
    keep = [i for i in dl_items if i not in moving]
    hrefs = {(HREF_RE.search(i) or [None, ""])[1] for i in on_items}
    new_on = sorted(on_items + [i for i in moving if (HREF_RE.search(i) or [None, ""])[1] not in hrefs], key=name)
    # Byt nedladdningslistan först (den står efter onlinelistan), sedan onlinelistan.
    page = page[:dl.start(2)] + "\n" + "".join(keep).rstrip("\n") + page[dl.end(2):]
    on = ON_RE.search(page)
    return page[:on.start(2)] + "\n" + "".join(new_on).rstrip("\n") + page[on.end(2):]


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    path = sys.argv[1]
    with open(path, encoding="utf-8", newline="") as f:
        page = f.read()
    new = move_online_cards(restructure(page))
    if new == page:
        print("unchanged")
        return
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(new)
    print("changed")


if __name__ == "__main__":
    main()
