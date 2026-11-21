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
Testa först lokalt (öppna `dist/index.html`). Publicera sedan från GitHub:

1. **Actions → Bygg och testa → Run workflow**, kryssa i **Publicera på rolfit.se** och klicka **Run workflow**.
2. Bygget testar, bygger och laddar upp `index.html`, `version.json` och ikonen till `public_html/program/switchlabbet/` via FTPS.
3. Kortet på https://rolfit.se/online/ sköts i repot [rolfit](https://github.com/rolftorgersen-droid/rolfit) och ändras inte härifrån.

Sidan hamnar på **https://rolfit.se/program/switchlabbet/**.

Kräver samma hemligheter som de andra programmen, inlagda i det här repot under *Settings → Secrets and variables → Actions*: `ROLFIT_FTP_HOST`, `ROLFIT_FTP_USER` och `ROLFIT_FTP_PASSWORD`. Vill du ha en annan mapp på servern, skapa variabeln `ROLFIT_FTP_DIR_SWITCHLABBET`.

Vanliga push-byggen publicerar ingenting – bara test och bygge.
