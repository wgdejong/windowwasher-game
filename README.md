# Windowwasher

Online spel voor maximaal 6 vrienden: samen ramen zemen in een woonwijk. Je zeemt ramen tegen de klok, verdient geld voor beter gereedschap en gekke hoeden, en zit elkaar ondertussen flink in de weg.

## Starten

Nodig: Node.js 24 of nieuwer. Open een terminal in deze map. De opdrachten hieronder gebruiken `npm.cmd`, omdat Windows `npm` in PowerShell standaard blokkeert; op Linux is het gewoon `npm`.

1. `npm.cmd install` (alleen de eerste keer)
2. `npm.cmd run wachtwoord` om je beheerderswachtwoord in te stellen
3. `npm.cmd start`
4. Open http://localhost:3000/beheer, log in en maak een link voor jezelf en voor elke vriend
5. Open een link om te spelen

Alleen testen? Maak twee links en open ze in twee losse vensters naast elkaar.

## Online spelen vanaf je eigen pc

1. Laat je router TCP-poort 3000 doorsturen naar poort 3000 op deze pc. Geef de pc in de router een vast adres.
2. Sta het spel toe in Windows Firewall. Open PowerShell als administrator. Haal eerst een eventuele blokkade van Node weg, want die gaat voor:
   `Remove-NetFirewallRule -DisplayName "Node.js JavaScript Runtime"`
   `New-NetFirewallRule -DisplayName "Windowwasher" -Direction Inbound -Program "C:\Program Files\nodejs\node.exe" -Protocol TCP -LocalPort 3000 -Action Allow`
3. Dubbelklik op het icoon Windowwasher op je bureaublad, of op `Windowwasher.exe` in deze map. Vanuit een terminal kan ook: `npm.cmd run start:online`.
4. Vul op http://localhost:3000/beheer je internetadres in bij "Adres voor vrienden" en maak voor elke vriend een link. De links blijven daar staan, zodat je ze later opnieuw kunt delen.

Niemand komt binnen zonder persoonlijke link. De beheerpagina werkt alleen op deze pc zelf. Het verkeer is niet versleuteld: deel in de chat dus geen geheimen. De browser kan bij vrienden waarschuwen dat de verbinding niet beveiligd is.

Niet meer online? Kies "Server afsluiten" in het menu bij de klok, of druk op Ctrl+C in de terminal. Wil je het helemaal dicht, haal dan ook de regel in je router weg en verwijder de firewallregel met `Remove-NetFirewallRule -DisplayName "Windowwasher"`.

### Icoontje bij de klok

Net van GitHub gehaald? Maak het programma dan eerst met `windows\maken.cmd`. Dat gebruikt de compiler die in Windows zit.

`Windowwasher.exe` start de server zonder venster en zet een icoontje bij de klok: groen is actief, oranje start op, rood is gestopt. Klik erop voor wie er online is, de ronde, het beheer, het logboek (`server.log`), het wachtwoord, opnieuw starten en afsluiten.

De broncode staat in `windows/Windowwasher.cs`. Na een wijziging maak je het programma opnieuw met `windows\maken.cmd`; sluit het eerst af. Wil je de meldingen live zien, gebruik dan `Windowwasher.cmd`, dat opent een gewoon venster.

## Installer voor een andere pc

`npm.cmd run installer` maakt `installer/Windowwasher-installer.exe` (ongeveer 27 MB). Daar zit alles in, ook Node.js. Je eigen spelers en wachtwoord gaan nooit mee. Nodig om te bouwen: Inno Setup 6 (`winget install JRSoftware.InnoSetup`).

- Alleen nodig voor wie zelf een server wil draaien. Meespelen gaat gewoon via een link in de browser.
- Het bestand heeft geen digitale handtekening. Windows waarschuwt daarom: kies "Meer informatie" en dan "Toch uitvoeren".
- De installer vraagt om beheerdersrechten, voor de programmamap en de firewallregel. Port forwarding in de router stel je zelf in.
- Bij de eerste start kies je een wachtwoord. Later wijzigen kan via het icoontje bij de klok.
- Spelers, wachtwoord en logboek staan in `%LOCALAPPDATA%\Windowwasher`. Die blijven bewaard bij een update en ook na verwijderen; wil je ze kwijt, verwijder dan zelf die map.
- Update: verhoog `version` in `package.json`, bouw opnieuw en voer de nieuwe installer uit. Sluit de server eerst af.

## Spelen

1. Loop naar de witte bus en druk op E om een ronde te starten. Dat kan ook op de beheerpagina.
2. Ga voor een vies raam staan en druk op E. Sleep met de linkermuisknop om te soppen en met de rechtermuisknop om schoon te trekken. Met Q wissel je van gereedschap, handig op een touchpad.
3. Donkere ramen hebben een dubbele laag vuil: die moet je twee keer soppen en trekken.
4. Emmer leeg? Vul hem met E bij de bus of bij een buitenkraan. Kranen zitten aan de gevel van elk tweede huis, onder een blauw bordje met een druppel. Raakt je emmer leeg, dan wijst een blauw bordje in beeld naar het dichtstbijzijnde water. Word je geduwd, dan mors je de helft.
5. Bovenramen: pak met R een ladder bij de bus, zet hem met E onder het raam en klim met E. W is omhoog, S omlaag, spatie loslaten. Bovenaan zeem je met E.

De wijk is een vierkant: vier straten waar je een rondje door kunt lopen, met een binnentuin in het midden. Bij de fontein daar kun je ook je emmer vullen. Op het kaartje linksboven zijn huizen met vieze ramen oranje. Per ronde zijn er ramen vies in twee straten; met meer spelers worden dat er drie of vier.

Er is één ladder per twee spelers. Wie snel draait met een ladder op zijn schouder, maait anderen omver. En wie op een ladder staat, kun je er van onderaf af schudden met F.

## Geld en winkel

Elk raam dat je schoon maakt levert geld op: € 10 beneden en € 15 boven, met een dubbele laag vuil anderhalf keer zoveel. De hele wijk op tijd schoon is € 50 extra. Een kapotte ruit kost € 25. Het geld gaat in één gezamenlijke kas.

Druk bij de witte bus op B voor de winkel. Bredere sponzen en trekkers, grotere emmers, snellere schoenen en extra ladders zijn voor iedereen; een hoed is alleen voor jezelf. Geld, spullen en hoeden blijven bewaard, ook als de server opnieuw start. Prijzen en verdiensten staan in `shared/gear.ts`.

## Verrassingen

Tijdens een ronde gebeurt er af en toe iets, met een geel balkje bovenin:

- **Storm:** losse ladders kunnen omwaaien, maar de regen vult je emmer.
- **Hittegolf:** sop droogt op, dus trek het meteen schoon.
- **Vogelplaag:** er komen veel meer vogels.
- **Spoedklus:** maak het aangewezen huis op tijd schoon voor € 75.

## Bewoners

Bewoners zwaaien, mopperen als hun raam lang vies blijft, geven soms € 5 fooi en worden boos om een kapotte ruit. Soms gooit iemand het raam open waar jij op de ladder staat. Je krijgt 3 seconden waarschuwing: klim omlaag of spring eraf met spatie, anders lig je in de tuin.

## Sponzen gooien

Houd T ingedrukt om te mikken en laat los om te gooien. Raak je een vriend, dan krijgt die een paar seconden schuim in beeld. Op een vies raam sop je er vast een plek mee in, ook boven. Een vogel, hond of agent raken kan ook. Elke worp kost wat water.

## Prijzen

Na de ronde krijgen spelers een prijs, zoals Glansmeester, Scherpschutter of Sopkoning. Daaronder staat wat jullie samen hebben verdiend.

## Tegenslag

- **Vogel:** landt boven een schoon raam en bevuilt het na een paar seconden. Ga bij het raam staan en druk op F om hem weg te jagen. Te laat? Dan moet je de klodder soppen en trekken.
- **Hond:** rent de straat in en loopt één speler omver, die daarbij de helft van zijn water morst. Spring eroverheen met spatie of stuur hem weg door op F te drukken als hij voor je staat. Wie op een ladder staat, laat hij met rust.

Een geel bordje wijst waar ze zijn. Met meer spelers komen ze vaker. Op de beheerpagina zet je ze aan of uit met "Tegenslag en verrassingen", samen met het weer, de spoedklus en de openzwaaiende ramen; dat geldt meteen.

## Stenen en politie

In de steegjes en de binnentuin liggen hoopjes stenen. Met `G` pak je er een, met `G` gooi je hem; het kringetje laat zien waar hij terechtkomt en wordt rood op een ruit. Wie een ruit breekt, wordt door de politie opgehaald en zit 10 seconden in de cel. Die is in het politiebureau aan de overkant van de wijk, met tralies aan de straat, dus iedereen kan komen kijken. Dat kan ook buiten een ronde. De ruit is na 25 seconden gemaakt; tot die tijd kan niemand dat raam zemen. De duur staat in `shared/stone.ts` (`SENTENCE` en `REPAIR`).

## Computerspelers

Op de beheerpagina kies je 0 tot en met 3 computerspelers. Ze halen zelf water, verplaatsen ladders en zemen alle ramen, iets langzamer dan een mens. Je herkent ze aan de antenne op hun pet. Ze spelen alleen mee als er iemand online is en maken plaats als er zes vrienden zijn. Voor elke computerspeler komen er ook wat vieze ramen bij.

## Rondes

Een ronde duurt standaard 10 minuten. De rondetijd en de hoeveelheid vuil stel je in op de beheerpagina.

## Besturing

WASD of pijltjes: lopen. Shift: rennen. Spatie: springen. E: gebruiken. R: ladder pakken of neerleggen. F: duwen of wegjagen. G: steen pakken of gooien. T: spons gooien. B: winkel bij de bus. 1: zwaaien. 2: juichen. 3: dansen. 4: uitlachen. Enter: chatten. M: geluid aan of uit. Rondkijken: slepen met een ingedrukte muisknop.

Beeldkwaliteit kies je op het startscherm. "Automatisch" begint op hoog en schakelt vanzelf terug als je computer het niet soepel bijhoudt.

## Indeling

- `shared/`: regels die server en client allebei gebruiken. `street.ts` is de indeling van de wijk, `gear.ts` de winkel en de verdiensten, `movement.ts` het lopen en botsen, `wash.ts` het zemen, `ladder.ts` de ladders, `mishap.ts` de vogel en de emotes.
- `server/`: toegang, beheer en de spelstand. `bots.ts` zijn de computerspelers, `mishaps.ts` de vogel en de hond, `police.ts` de stenen en de politie, `route.ts` hoe die de weg vinden, `events.ts` de verrassingen, `residents.ts` de bewoners, `sponges.ts` de sponzen, `shop.ts` de kas en `round.ts` de rondes en prijzen.
- `client/`: wat je in de browser ziet
- `data/`: spelers, instellingen, de kas (`winkel.json`) en wachtwoord (gehasht). De persoonlijke links van spelers staan er leesbaar in, dus deel deze map niet.

## Instellingen (omgevingsvariabelen)

- `PORT`: poort, standaard 3000
- `HOST`: adres waarop de server luistert, standaard alleen deze pc
- `DATA_DIR`: andere map voor `data/`
- `TRUST_PROXY=1`: alleen achter een eigen reverse proxy met https
- `FAKE_LAG_MS`: bootst een trage verbinding na, bijvoorbeeld 150

## Controleren

`npm.cmd test` en `npm.cmd run typecheck`
