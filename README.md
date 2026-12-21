# Jeff’s Roosterapp — ontwikkelversie

Interne FOH-roosterapp. Deze branch bevat de technische basis voor de nieuwe planner; **geen productieklare release**. Zie [technische inventarisatie](docs/technical-inventory.md) voor de status en beperkingen.

## Lokale, geïsoleerde testomgeving

Vereisten: Node 22+ (getest op 24), npm, Docker met Compose. Gebruik nooit de productie-URL of echte medewerkersgegevens.

```sh
docker compose -f compose.test.yml up -d
npm ci
```

Kopieer `.env.example` naar `.env` en gebruik uitsluitend de lokale testdatabase. Stel voor lokaal inloggen een eigen willekeurige `NEXTAUTH_SECRET` in. `.env` wordt niet gecommit. Migreer en test:

```sh
npx prisma migrate deploy
npm run typecheck
npm test
npm run test:db
npm run build
npm run test:http
npm run seed:test
npm run dev
```

Voor de test- en seedcommando's moeten `DATABASE_URL` en `ROOSTERAPP_TEST_DB=1` in de shell beschikbaar zijn (of gebruik `node --env-file=.env --import tsx ...`). `DATABASE_URL` moet naar localhost wijzen met een databasenaam die eindigt op `_test`. De HTTP-test start tijdelijk een eigen lokale app en e-mailsink; er wordt geen mail naar echte ontvangers verstuurd. `seed:test` maakt twaalf fictieve planbare profielen, een beheerder en twee weken. De uitvoer toont alleen de gegenereerde fictieve inlogadressen. Voor interactief lokaal inloggen is een eigen lokale SMTP-sink nodig; geen productie-SMTP instellen.

Voor Windows kan dezelfde Compose-setup in PowerShell worden gebruikt; laad de testvariabelen uit `.env` in de shell of gebruik de genoemde `node --env-file` opdracht. Sluit de testdatabase af met `docker compose -f compose.test.yml down`. Gebruik niet `down -v` tenzij je de lokale fictieve data bewust wilt wissen.

## Planner

- Accountrechten staan los van FOH-werkrollen. Alleen actieve, expliciet planbare profielen met geconfigureerde contractgrenzen worden ingepland.
- Indiening van zeven dagen is expliciet. Lege conceptwaarden zijn geen bevestiging. Een vast patroon is een afzonderlijke bron. Kopieer vorige week laadt een concept, geen indiening.
- Eén dienst kan meerdere benodigde plaatsen hebben; voeg deze toe in het conceptrooster. De auto-fill vult beschikbare plaatsen over de week, laat bestaande toewijzingen (ook locks) intact en meldt ongevulde plaatsen. Een begrensde deterministische zoekmethode geeft `optimal` bij volledig doorzochte oplossingsruimte of `best-found` bij de zoekgrens. Een onafhankelijke validator controleert het resultaat vóór opslag; concepten met ongeldige bestaande toewijzingen worden niet automatisch overschreven.
- Tijdstippen zijn Amsterdamse lokale tijd, kalenderdatums worden als UTC-datum opgeslagen. Nacht, weekovergang en zomer-/wintertijd zijn opgenomen. Ambigue of onbestaande start/eindtijden worden expliciet geweigerd. Maximale uren gebruiken aanwezigheid inclusief pauzes als conservatieve grens; geplande betaalde uren trekken pauze af. Dit is geen salarisberekening.
- Buiten een afgeschermde lokale testdatabase is publicatie standaard geblokkeerd totdat `ROOSTERAPP_ENABLE_PUBLISH=1` een bewuste vrijgave uitvoert. Mutaties zijn per bedrijf geserialiseerd en transactioneel. Publicatie controleert opnieuw de harde geïmplementeerde regels en dekking; de beschikbaarheid wordt blijvend gelockt. Employee ziet alleen eigen gepubliceerde diensten.
- **Niet live gebruiken** totdat de openstaande security- en bedrijfsregelchecks zijn afgetekend. Er is geen automatische WhatsApp-/e-mailreminder en geen productie-migratie uitgevoerd.

## Weekplanner en templates

Open het weekrooster als manager: medewerkers staan in rijen, weekdagen in kolommen. Onder het grid kun je diensten toevoegen, handmatig toewijzen, vastzetten en lege diensten aanpassen. Beheer kan vanuit de week een template opslaan. Pas een template toe via de preview; aanvullen slaat identieke diensten over, vervangen kan alleen op de geselecteerde dagen zonder toewijzingen. Teamvereisten worden per dienstgroep ingesteld. Leerlingen vereisen een mentor in diezelfde groep; ontbrekende shiftleaders worden gemarkeerd. Zie de technische documentatie voor de beperkingen en de releaseblokkade.

## Beschikbaarheid importeren (Excel/CSV)

Open als manager een conceptweek en kies **Beschikbaarheid importeren**. Download het CSV-voorbeeld (te openen in Excel) of maak een .xlsx met dezelfde vier kolommen op het eerste tabblad. Voorbeeld:

```csv
medewerker;datum;beschikbaarheid;tijd
Voorbeeldmedewerker;2026-12-21;ALL_DAY;
Voorbeeldmedewerker;2026-12-22;FROM;17:00
Voorbeeldmedewerker;2026-12-23;NONE;
Voorbeeldmedewerker;2026-12-24;UNTIL;16:00
Voorbeeldmedewerker;2026-12-25;NONE;
Voorbeeldmedewerker;2026-12-26;ALL_DAY;
Voorbeeldmedewerker;2026-12-27;ALL_DAY;
```

- Exacte unieke naam of e-mailadres van een actief planbaar profiel. Per medewerker zeven unieke kalenderdagen binnen de geselecteerde ISO-week; meerdere collega's per bestand.
- CSV UTF-8, komma of puntkomma; .xlsx (geen .xls), vier kolommen, max. 700 regels en 1 MB. Bestanden met formules, samenvoegingen of buitenproportionele bereiken worden geweigerd. Data in ISO-formaat of dd-mm-jjjj; echte Excel-datum/tijdcellen worden gelezen. Tijd alleen bij FROM/UNTIL, per half uur. Nederlandse labels zijn ook mogelijk.
- Controleer de preview (naam, datum, status, tijd en bestaande beschikbaarheid). Bij fouten wordt niets opgeslagen. Overschrijven vereist extra bevestiging. Een gewijzigde invoer of database maakt de preview ongeldig. Upload wordt niet als bestand opgeslagen; alleen bevestigde beschikbaarheid en audit. Geen AI/OCR in de roosterapp zelf: screenshots kunnen in ChatGPT worden omgezet naar dit vaste CSV-formaat; onduidelijke of ontbrekende gegevens eerst verifiëren.
- Geïmporteerde volledige weken tellen als ingediende beschikbaarheid en overrulen een vast weekpatroon. Er worden geen ontbrekende dagen ingevuld.

## Review, herberekenen en verzoeken

- **Ter review sturen** vereist een volledig valide concept. Beheer publiceert alleen een actueel gereviewd rooster; relevante wijzigingen maken review ongeldig. De eerste publicatie en goedgekeurde ruilen schrijven een versie-snapshot. De laatste wijziging is zichtbaar voor planners; medewerkers zien alleen wijzigingen van hun eigen diensten.
- **Gecontroleerd herberekenen** vervangt uitsluitend niet-gelockte automatische toewijzingen na een expliciete verschilpreview; handmatige, gelockte en andere weken blijven behouden. Ongedaan maken is één stap en wordt geweigerd bij gewijzigde invoer of als het vorige rooster niet meer valide is. Geen automatische wijziging van gepubliceerde roosters.
- **Verlof en ruilen** via Dashboard: medewerker vraagt verlof in hele Amsterdamse kalenderdagen. Planner keurt goed of af; bij al toegewezen diensten moet eerst de bezetting opgelost worden. Ruil uitsluitend tussen twee eigen toekomstige, niet-vastgezette gepubliceerde diensten binnen dezelfde week: collega biedt een dienst aan, aanvrager stemt in, bevoegde planner (niet deelnemend) beslist. Nieuwe versie ontstaat alleen na hernieuwde regelvalidatie. Statussen en audit zijn in de app beschikbaar; push/e-mail/WhatsApp zijn nog niet aangesloten.
- Veiligheidsblokkade voor productiepublicatie en -ruil blijft actief. Geen productie- of previewdatabase-migratie uitgevoerd.
