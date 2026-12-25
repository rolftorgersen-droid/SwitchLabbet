# Switchlabbet

Interaktivt läromedel för att lära sig konfigurera **Cisco Catalyst 9200 (IOS-XE)** och **Aruba 2930F (AOS-S)** – grundkonfiguration, VLAN, trunkar, management/SSH, härdning och felsökning. Allt körs i webbläsaren med en simulerad CLI. Inga riktiga switchar påverkas.

## Innehåll
- **Terminal** med samma kommandon som på riktiga switchar, förkortningar, `?`-hjälp, Tab-komplettering, `do`, `| include/section` och realistiska felmeddelanden
- **Portpanel** som visar VLAN, trunkar och avstängda portar live
- **12 labbar** med automatisk rättning – för både Cisco och Aruba, från grundkonfiguration till länkaggregering (LACP) och routing på core-switchar
- **Fyra switchar**: accessswitcharna Catalyst 9200 och 2930F samt de modulära core-switcharna Catalyst 9407R och 5406R zl2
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

## Släppa en ny version
1. Höj `VERSION` och skriv ett nytt avsnitt överst i `CHANGELOG.md`. Kör `python3 build.py` så att `dist/` följer med.
2. Testa genom att öppna `dist/index.html` i webbläsaren.
3. Gör en commit på `main` med `[släpp]` i meddelandet. GitHub Actions testar, bygger och laddar upp till **https://rolfit.se/program/switchlabbet/**. Andra commits kontrolleras bara.

Kräver hemligheterna `ROLFIT_FTP_HOST`, `ROLFIT_FTP_USER` och `ROLFIT_FTP_PASSWORD` under *Settings → Secrets and variables → Actions*. Vill du ha en annan mapp på servern, skapa variabeln `ROLFIT_FTP_DIR_SWITCHLABBET`.

## Licens
[MIT](LICENSE) – fri att använda, ändra och sprida.

Switchlabbet är ett fristående läromedel och har ingen koppling till Cisco eller HPE Aruba Networking. Produktnamnen tillhör respektive ägare. Simulatorn efterliknar kommandona men är förenklad – kontrollera alltid mot tillverkarens dokumentation.
