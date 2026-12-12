# Erster Schnee

Schneefall auf dem Fernseher, den man mit der LG Magic Remote verwirbeln kann.
Der Schnee sammelt sich am Boden, kreisende Bewegungen des Zeigers erzeugen Wirbel,
und starke Wirbel wirbeln liegenden Schnee wieder auf.

Zielplattform: LG webOS TV (Web-App) ab webOS 3.x (Chromium 38), daher nur ES5 und keine CSS-Variablen. Läuft auch in jedem Desktop-Browser.

![Schneefall mit Schneedecke bei Stärke ×32](docs/screenshots/schneedecke.jpg)

| Start (Stärke ×1) | Wirbel mit dem Zeiger | Pfeiltasten (Fokus auf „Tauen“) |
|---|---|---|
| ![Start](docs/screenshots/start.jpg) | ![Wirbel](docs/screenshots/wirbel.jpg) | ![Bedienung](docs/screenshots/bedienung.jpg) |

<sub>Aufgenommen im Desktop-Browser (1920 × 1080, verkleinert). Auf dem Fernseher
läuft die Sparfassung mit halber Zeichenauflösung und weniger Flocken.
Neu erzeugen: `npm run screenshots`.</sub>

## Bedienung

| Eingabe | Wirkung |
|---|---|
| Zeiger der Magic Remote bewegen | rührt die Luft um; im Kreis bewegen erzeugt Wirbel |
| Rote Taste / „Weniger“ | weniger Schnee (Stärke halbieren) |
| Grüne Taste / „Mehr Schnee“ | mehr Schnee (Stärke verdoppeln, bis ×32) |
| Gelbe Taste / „Tauen“ | Schneedecke weg, Stärke zurück auf ×1 |
| Blaue Taste / „Windstoß“ | kräftiger Wirbel an zufälliger Stelle |
| Play/Pause / „Musik“ | Spieluhr-Musik ein/aus (startet automatisch, sehr leise) |
| Pfeiltasten links/rechts, OK | Buttons auswählen und auslösen |
| Zurück | App beenden |

Die Infozeile zeigt Schneehöhe, Stärke, Flockenzahl und Bildrate (fps).
An der Bildrate lässt sich ablesen, ob der Fernseher die Flockenzahl schafft.

## Aufbau

```
schnee-webos/
├── app/                 Inhalt des App-Pakets (.ipk)
│   ├── appinfo.json     App-Beschreibung für webOS (ID, Version, Icons)
│   ├── index.html       Oberfläche und Styles
│   ├── schnee.js        Schnee, Strömung, Eingabe
│   ├── musik.js         Spieluhr „Leise rieselt der Schnee“ (Web Audio)
│   ├── icon.png         80 × 80
│   ├── largeIcon.png    130 × 130
│   └── splash.png       1920 × 1080, Startbild
├── tools/js2doxygen.py  Doxygen-Filter für JavaScript
├── tools/check-node.js  bricht npm-Befehle bei ungeeigneter Node-Version ab
├── tools/screenshots.mjs  erzeugt die Screenshots in docs/screenshots/
├── docs/architektur/    LikeC4-Architekturmodell
├── Doxyfile             Doxygen-Konfiguration
└── package.json         webOS-CLI und Kurzbefehle
```

## So funktioniert es

Jedes Bild (Frame) läuft in drei Schritten:

1. **Luftströmung** auf einem groben Gitter (20 px pro Zelle), vereinfachtes
   „Stable Fluids“-Verfahren: Strömung weitertragen, Wirbel verstärken,
   divergenzfrei machen, abbremsen. Der Zeiger gibt Kraft in dieses Feld.
2. **Flocken** folgen mit Trägheit der Luft, dem langsam wechselnden Grundwind
   mit Böen und einem leichten Taumeln. Ferne Flocken sind kleiner, langsamer
   und dunkler.
3. **Schneedecke** als Höhenprofil aus 4 px breiten Säulen. Landende nahe Flocken
   erhöhen sie, Schnee rutscht seitlich ab, starke Bodenwirbel tragen ihn ab.

Details stehen in den Kommentaren von `app/schnee.js` und in der Doxygen-Doku.

## Musik

`app/musik.js` spielt eine Strophe „Leise rieselt der Schnee“ als Spieluhr in Schleife.
Die Töne werden mit der Web Audio API erzeugt, es gibt keine Audiodatei.

- Melodie: gemeinfrei (Eduard Ebel, †1905).
- Noten und Begleitung: aus [„Leise rieselt der Schnee.mid“](https://commons.wikimedia.org/wiki/File:Leise_rieselt_der_Schnee.mid)
  von Rabanus Flavus (Peter Gerloff), Wikimedia Commons, **CC0 1.0**. Keine Namensnennung nötig,
  sie steht trotzdem im Quelltext.

Lautstärke und Tempo: `VOLUME` und `BEAT` in `musik.js`.

## Entwickeln

Voraussetzungen: Node.js 18–20 (siehe `.nvmrc`). Die webOS-CLI ist lokal im Projekt installiert.

> **Nicht mit Node 22:** Dort stürzt die webOS-CLI ab und setzt dabei
> `~/.webos/tv/novacom-devices.json` zurück, eingetragene Fernseher sind danach weg.
> Die npm-Befehle prüfen das vorab (`tools/check-node.js`) und brechen sonst ab.
> Abhilfe: `nvm use` oder `PATH=/usr/bin:$PATH npm run …`

```bash
npm install                 # webOS-CLI installieren
npm run package             # baut dist/de.biener.schnee_<version>_all.ipk
```

Im Browser testen: `app/index.html` direkt öffnen.

### Auf dem Fernseher

1. Auf dem TV die App **Developer Mode** aus dem LG Content Store installieren,
   mit dem LG-Konto anmelden, „Dev Mode Status“ einschalten, TV neu starten.
2. Einmalig den TV als Gerät `glotze` eintragen (IP und Passphrase zeigt die Developer-Mode-App):
   ```bash
   npx ares-setup-device
   ```
3. Installieren und starten:
   ```bash
   npm run package && npm run install-tv && npm run launch
   ```
4. Debuggen mit den Chrome DevTools: `npm run inspect`

Der Entwicklermodus läuft nach 50 Stunden ab und muss in der Developer-Mode-App verlängert werden.

## Architektur (LikeC4)

`docs/architektur/schnee.c4` beschreibt die App als LikeC4-Modell mit den Sichten
Systemkontext, Auf dem Fernseher, Aufbau der App, Bauen und Ausliefern sowie den
Abläufen „Ein Frame“ und „Wirbel mit der Magic Remote“.

```bash
npm run arch          # Vorschau im Browser (http://localhost:5173)
npm run arch-check    # Modell prüfen
```

Das Modell bei Änderungen an Modulen, Tasten oder Build mitpflegen.

## Code-Dokumentation

```bash
sudo apt install doxygen    # einmalig
npm run docs                # erzeugt docs/html/index.html
```

## Offene Punkte

- **Leistung auf echten TVs prüfen.** Bei Stufe ×32 sind es bis zu 15.000 Flocken
  (`MAX_FLAKES` in `schnee.js`). Falls die Bildrate einbricht, Obergrenze senken.
- **App-ID und Hersteller festlegen** (`app/appinfo.json`). Die ID ist nach der
  Veröffentlichung nicht mehr änderbar.
- **Veröffentlichung im LG Content Store:** Seller-Konto (LG Seller Lounge),
  Store-Texte, Screenshots, Altersfreigabe, Datenschutzerklärung. Die App erhebt
  keine Daten und lädt nichts aus dem Internet.
- `npm audit` meldet Schwachstellen in Abhängigkeiten der webOS-CLI. Sie betreffen
  nur das Entwicklungswerkzeug, nicht das App-Paket.

## Spenden

Die App ist kostenlos. Wer sich trotzdem bedanken möchte, kann gern per PayPal
an **elena.biener@gmx.net** spenden. Vielen Dank!

## Lizenz

[MIT](LICENSE), Copyright (c) 2026 Michael Biener.

Die Noten in `app/musik.js` stammen aus einer CC0-Quelle (siehe Abschnitt Musik)
und sind davon unabhängig frei verwendbar.
