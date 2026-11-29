# Switchlabbet – instruktioner för Claude

All text i programmet, i commits och i dokumentation skrivs på **svenska**.

## Ändringar och släpp

Rolf testar själv i Visual Studio innan något släpps. GitHub Actions kostar minuter, så bygget körs **bara vid släpp**.

1. **Gör ändringen** på en gren (eller direkt på `main` om Rolf vill), följ befintlig stil och pusha.
   Rolf hämtar i Visual Studio, bygger och testar. Kompileringsfel rapporterar han – rätta och pusha igen.
2. **När Rolf säger "släpp":**
   - Höj versionen i `Directory.Build.props` (`VersionPrefix`): rättningar → PATCH, nya funktioner → MINOR.
   - Skriv ett nytt avsnitt överst i `CHANGELOG.md`: `## [X.Y.Z] – ÅÅÅÅ-MM-DD` med punkter som börjar med
     `**Nytt**:`, `**Förbättrat**:` eller `**Rättat**:` (skrivet för användaren). Uppdatera versionen i `README.md` om den står där.
   - Commit till `main` med **`[släpp]`** i meddelandet (t.ex. `X.Y.Z: … [släpp]`) – vid merge av en gren:
     squash-merge med `[släpp]` i titeln. Bara då startar arbetsflödet **Bygg** och publicerar release `vX.Y.Z`
     på GitHub och filerna på `rolfit.se/program/switchlabbet/`. Commits utan `[släpp]` bygger inte alls.
   - Rött bygge: läs loggen, rätta och gör en ny commit med `[släpp]`. Hoppa aldrig över eller stäng av kontroller.
3. **Kontrollera** att `https://rolfit.se/program/switchlabbet/version.json` visar den nya versionen och svara Rolf kort:
   vad som ändrades, ny version och länken https://rolfit.se/program/switchlabbet/.

Säg ärligt att programmet inte har körts i molnmiljön – kontrollen där är att koden kompilerar och att installationsfilen byggs.
