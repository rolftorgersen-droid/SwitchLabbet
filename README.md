# Switchlabbet

Interaktivt läromedel för att lära sig konfigurera **Cisco Catalyst 9200 (IOS-XE)** och **Aruba 2930F (AOS-S)** – grundkonfiguration, VLAN, trunkar, management/SSH, härdning och felsökning. Allt körs i webbläsaren med en simulerad CLI. Inga riktiga switchar påverkas.

## Innehåll
- **Terminal** med riktiga kommandon, förkortningar, `?`-hjälp, Tab-komplettering, `do`, `| include/section` och realistiska felmeddelanden
- **Portpanel** som visar VLAN, trunkar och avstängda portar live
- **8 labbar** med automatisk rättning – för både Cisco och Aruba
- **Skicka konfiguration** – klistra in en hel konfiguration och kör den rad för rad, eller hämta running-config och förfina den
- **Konfiggenerator** – grundkonfig för båda tillverkarna sida vid sida
- **Fusklapp** Cisco vs Aruba och en **guide** från kartong till drift

## Struktur
| Sökväg | Innehåll |
|---|---|
| `src/engine.js` | CLI-motorn: kommandotolk, Cisco- och Aruba-modell, show-kommandon, generator |
| `src/labs.js` | Labbarna, uppgifter och kontroller |
| `src/ui.js` | Gränssnittet |
| `src/style.css`, `src/shell.html` | Utseende och sidmall |
| `tests/labs.test.js` | Kör alla labbars facit genom motorn och kontrollerar resultatet |
| `dist/index.html` | Färdigbyggd fil (en enda fil, inga beroenden) |

## Bygga och testa
```
node tests/labs.test.js
python3 build.py
```
Öppna sedan `dist/index.html` i webbläsaren. Versionen sätts i filen `VERSION` och visas i sidomenyn.

## Publicera på rolfit.se
Testa först lokalt. Ladda sedan upp `dist/index.html` till t.ex. `rolfit.se/switchlabbet/index.html`. Filen innehåller allt (CSS, JavaScript, ikon) – ingen PHP eller databas behövs. Framsteg sparas i besökarens webbläsare (localStorage).

GitHub Actions bygger och testar vid varje push och lägger den byggda filen som artefakt (*Switchlabbet-dist*).
