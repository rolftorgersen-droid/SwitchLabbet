# Ändringslogg

## 1.2.0 – 2026-12-25
- **Nytt**: Labb 9 – länkaggregering (LACP). Slå ihop två kablar till en länk, dra ur den ena och se att trafiken fortsätter. Core-labbarna är nu 10–12.
- **Nytt**: Fler kommandon på både Cisco och Aruba: MAC-tabell, grannar (CDP och LLDP), ARP, logg, länkgrupper, portsäkerhet, röst-VLAN, DHCP-skydd, loopskydd och felräknare.
- **Förbättrat**: I mobilen växlar du mellan uppgifterna och terminalen med två knappar längst ned. Uppgiften du håller på med syns ovanför terminalen.
- **Förbättrat**: Ett meddelande visas när en uppgift blir klar, och fusklappen har fått de nya kommandona.
- **Rättat**: Fri träning säger rätt antal switchar.
- **Nytt**: Öppen källkod med MIT-licens.

## 1.1.3 – 2026-11-21
- RolfITs gemensamma toppmeny visas överst (Online › Lär dig › Switchlabbet, plus Online · Program · Säg hej). Den egna länken i sidomenyn är borttagen.

## 1.1.2 – 2026-11-21
- Switchlabbet ligger nu under Online på rolfit.se. Länken i sidomenyn heter ”Allt online” och går till rolfit.se/online/.
- Publiceringen ändrar inte längre programsidan rolfit.se/program/. Den sidan och Online-sidan sköts av repot rolfit.

## 1.1.1 – 2026-11-20
- Programsidan rolfit.se/program/ delas upp i Onlineprogram och Nedladdningsbara program; Switchlabbet ligger under Onlineprogram.
- Copyright-rad (© 2026 Torgersen) i sidomenyn.

## 1.1.0 – 2026-11-20
- Två modulära core-switchar: Cisco Catalyst 9407R och Aruba 5406R zl2.
- Klickbart chassi under terminalen: sätt i och ta ur moduler (supervisor, 48x 1G, 24x 10G, zl2-moduler) med loggmeddelanden som på riktiga switchar.
- Portnamn efter slot (Te2/0/1, B1), portintervall över moduler och show module / show modules.
- Routing: ip routing, statiska routes och show ip route på alla switchar.
- Tre nya labbar: chassi och moduler, VLAN och nedlänkar, routing mellan VLAN.
- Fusklapp och guide utökade med core-switchar.

## 1.0.1 – 2026-11-20
- Länk tillbaka till programsidan på rolfit.se i sidomenyn.

## 1.0.0 – 2026-11-20
- Första versionen.
- Simulerad CLI för Cisco Catalyst 9200L (IOS-XE) och Aruba 2930F (AOS-S).
- Åtta labbar: grundkonfiguration, VLAN, accessportar, trunk/upplänk, management och SSH, förfina och härda, felsökning samt trunk mellan Cisco och Aruba.
- Skicka konfiguration rad för rad, hämta running-config för förfining, exempel på deltaändringar.
- Konfiggenerator för båda tillverkarna, fusklapp Cisco vs Aruba och guide.
- Framsteg och switchar sparas i webbläsaren.
