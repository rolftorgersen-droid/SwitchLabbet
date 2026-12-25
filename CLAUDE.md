# Switchlabbet – instruktioner för Claude

All text i programmet, i commits och i dokumentation skrivs på **svenska**.

Switchlabbet är en webbsida (HTML, CSS och JavaScript utan beroenden) av Rolf Torgersen som simulerar Cisco- och Aruba-switchar.
Användaren skriver ofta från telefonen.

## Ändringar och släpp

Rolf testar själv innan något släpps. Repot är publikt, så GitHub Actions är gratis: arbetsflödet **Kontroll**
kontrollerar varje push. Publiceringen körs **bara vid släpp**.

1. **Gör ändringen** i `src/`, höj versionen i filen `VERSION` (rättningar → PATCH, nya funktioner → MINOR) och skriv ett avsnitt överst i
   `CHANGELOG.md`: `## X.Y.Z – ÅÅÅÅ-MM-DD` med punkter som börjar med `**Nytt**:`, `**Förbättrat**:` eller `**Rättat**:`. Versionerna måste stämma, annars stoppar `build.py`.
2. Kör `node tests/labs.test.js` och `python3 build.py`, titta på sidan i en webbläsare (även i mobilbredd) och pusha – `dist/` ska vara med.
   Vänta tills arbetsflödet **Kontroll** är grönt. Programmet finns bara online, så Rolf testar på rolfit.se efter släpp.
3. **När Rolf säger "släpp":** commit till `main` med **`[släpp]`** i meddelandet. Bara då bygger arbetsflödet och laddar upp till
   `rolfit.se/program/switchlabbet/`. Rött bygge: läs loggen, rätta och gör en ny commit med `[släpp]`. Hoppa aldrig över kontroller.
4. **Kontrollera** att `https://rolfit.se/program/switchlabbet/version.json` visar den nya versionen och svara Rolf kort med länken.

## Bra att veta

- `src/engine.js` – CLI-motorn. Kommandon läggs till med `D('mönster','hjälptext',funktion)` i `C.*` (Cisco) och `A.*` (Aruba).
- Länkgrupper (Port-channel/Trk) har portnummer `LAG + n` (9001 osv.) i `d.ports`. `eff(d).lag` visar vilka portar som är aktiva.
- Nya inställningar sparas som valfria fält (finns inte när de är av), så att gamla sparade sessioner i webbläsaren fortsätter att fungera.
- `src/labs.js` – labbarna. Varje uppgift har en kontroll (`c`) och facit (`s`); testet kör facit och kräver att kontrollen blir klar.
- Kortet på rolfit.se/online/ sköts i repot `rolfit`.
