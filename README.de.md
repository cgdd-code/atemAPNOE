# atemAPNOE

[English](README.md) · **Deutsch**

Offline-Browser-App zur Auswertung und Visualisierung exportierter Daten von ResMed-Beatmungsgeräten (USB-Stick oder SD-Karte) – Tageskurven, Langzeit-Statistik, Datentabellen und Exporte (OSCAR-CSV, JSON, CSV, Markdown, PDF). Eine HTML-Datei, per Doppelklick geöffnet: kein Server, keine Installation, kein Konto, kein Netzwerk.

**Webseite: [cgdd-code.github.io/atemAPNOE](https://cgdd-code.github.io/atemAPNOE/)** · **[App direkt im Browser öffnen](https://cgdd-code.github.io/atemAPNOE/app/)**

Version **0.3.0** · [Changelog](CHANGELOG.md) · [Benutzeranleitung (DE)](help/de.html) · [User guide (EN)](help/en.html) · Lizenz: [The Unlicense](LICENSE)

> [!WARNING]
> **Vibecoding-Software – bitte lesen.**
> atemAPNOE wurde weitgehend mit einem KI-Programmierassistenten (Claude Code) geschrieben und **nicht** formal geprüft, validiert oder zertifiziert.
> Getestet wurde es bisher **nur mit Daten eines einzigen ResMed Stellar 150**. Andere Geräte (AirSense, AirCurve, Lumis, Astral …), Firmware-Stände oder Einstellungen können – unbemerkt – zu falschen oder unvollständigen Ergebnissen führen.
> Es ist **kein Medizinprodukt**. Treffen oder ändern Sie keine Therapieentscheidungen auf dieser Grundlage; sprechen Sie mit Ihrem Arzt, Ihrer Ärztin oder Ihrem Versorger.

> [!CAUTION]
> **Gesundheitsdaten.** Beatmungsdaten sind Gesundheitsdaten, eine besondere Kategorie personenbezogener Daten (Art. 9 DSGVO). atemAPNOE verarbeitet sie **ausschließlich lokal im Browser** und kann keine Netzwerkverbindungen aufbauen. Exporte, Ausdrucke und Screenshots enthalten trotzdem Gesundheitsdaten – überlegen Sie, wem Sie sie geben. Seriennummer, Diagnose und Körpergröße sind standardmäßig ausgeblendet und von Exporten ausgeschlossen. **Hängen Sie niemals echte Therapiedaten an Issues an.**

![Tagesansicht](docs/screenshots/de/02-daily.png)

## Inhalt

- [Schnellstart](#schnellstart)
- [Funktionen](#funktionen)
- [Desktop-App (Windows und macOS)](#desktop-app-windows-und-macos)
- [Unterstützte Daten und Grenzen](#unterstützte-daten-und-grenzen)
- [Datenschutz](#datenschutz)
- [Architektur](#architektur)
- [Entwicklung und Tests](#entwicklung-und-tests)
- [Versionierung](#versionierung)
- [Haftungsausschluss](#haftungsausschluss)
- [Lizenz](#lizenz)

## Schnellstart

1. Repository herunterladen oder klonen.
2. `index.html` doppelklicken (aktueller Chrome, Edge, Firefox oder Safari).
3. Gerätedaten exportieren (das Stellar 150 exportiert auf einen USB-Stick, andere Geräte schreiben auf eine SD-Karte), **Exportordner auswählen** klicken und eine *Kopie* des Exportordners wählen – oder den Ordner ins Fenster ziehen.
4. Keine Daten zur Hand? Den mitgelieferten Ordner [`demo-data/`](demo-data) wählen: 60 Tage **synthetische** Daten mit vier Detailnächten.

Die Sprache (Deutsch/Englisch) richtet sich nach dem Browser und lässt sich oben mit **DE | EN** umschalten. **Hilfe** öffnet die ausführliche Benutzeranleitung.

## Funktionen

### Import

Den ganzen Exportordner (mit Unterordnern) hineinziehen oder per Schaltfläche wählen; einzelne Dateien gehen auch. Alles wird lokal gelesen; was gefunden wurde, zeigt die Datenprüfung.

![Startseite](docs/screenshots/de/01-start.png)

### Geräte-Archiv (optional)

Das Gerät hebt Detailnächte nur begrenzt auf. Mit dem **Geräte-Archiv** bewahrt atemAPNOE jeden Import dauerhaft in diesem Browser auf (IndexedDB) – ein Archiv je Gerät, erkannt an Seriennummer, Produkt und Modell. Jeder neuere Export der Gerätedaten **ergänzt** das Archiv:

- Bevor etwas gespeichert wird, vergleicht ein **Prüfbericht** jeden Tag und jede Session mit dem Archiv: *neu*, *identisch (bestätigt)*, *vervollständigt* (ein Tag, der beim vorigen Export noch lief), *im Archiv vollständiger* (älterer Export – nichts wird überschrieben) oder *Widerspruch*. Mindestens ein identischer Tag oder eine identische Session belegt, dass der Export wirklich an das Archiv anschließt; eine Lücke, ein neues Gerät oder zurückgesetzte Gerätedaten müssen bestätigt werden.
- Widersprüchliche Seriennummern oder beschädigte Kerndateien **blockieren** den Import. Echte Widersprüche entscheiden Sie je Eintrag (Archiv behalten / neuen Stand verwenden); beide Fassungen bleiben gespeichert, die Entscheidung ist später änderbar.
- Rohdateien werden unverändert und per SHA-256 dedupliziert gespeichert (gzip, wo es sich lohnt). Beim Öffnen werden alle Importe wie ein vollständiger Export zusammengeführt; die Daten-Tabelle zeigt den Importverlauf und die Quelle jedes Tages und jeder Session.
- **Sicherungsdatei** `.atemapnoe` je Gerät (gewöhnliches ZIP mit den Originaldateien und einem Manifest) – übersteht das Löschen der Browserdaten und erlaubt den Umzug auf einen anderen Rechner; die Wiederherstellung mischt mit derselben Prüfung ein.

![Prüfbericht: Der Export ergänzt das Archiv](docs/screenshots/de/15-archive-preview.png)

![Geräte-Archiv auf der Startseite](docs/screenshots/de/14-archive-home.png)

### Tagesansicht

Kennzahlen der Nacht (Nutzung, AHI, Apnoen/Hypopnoen, IPAP/EPAP, Leckage, Minutenvolumen, spontane Triggerung) und synchronisierte Kurven: Ereignisse, Atemfluss, Maskendruck mit IPAP/EPAP, Leckage, Atemzugvolumen, Minuten-/alveoläre Ventilation, Atemfrequenz, Ti/Te sowie – mit Oximeter – SpO₂ und Puls. Ein Navigator zeigt die ganze Nacht; der Kalender markiert genutzte Tage und Tage mit Detaildaten.

### Zoomen, Verschieben, Tooltip

Ziehen zum Zoomen, Mausrad zoomt an der Mausposition, <kbd>Umschalt</kbd> + Ziehen/Mausrad verschiebt, Doppelklick zeigt die ganze Nacht, feste Fenster (1 Min / 5 Min / 1 Std), Tastatursteuerung im fokussierten Diagramm. Der Fadenkreuz-Tooltip listet alle Kanäle zum Zeitpunkt; Ereignisse lassen sich über alle Kurven legen.

![Auf 5 Minuten gezoomt mit Tooltip](docs/screenshots/de/03-zoom-tooltip.png)

### Tage nur mit Tageswerten

Für Tage, die nur in der Tageszusammenfassung des Geräts (`STR.edf`) stehen, werden Nutzungsintervalle und die Gerätestatistik gezeigt.

![Tag nur mit Tageswerten](docs/screenshots/de/05-daily-values-only.png)

### Dunkles Farbschema

Folgt dem Betriebssystem, bis Sie selbst umschalten; jede Kurvenfarbe hat eine abgestimmte dunkle Variante.

![Dunkles Farbschema](docs/screenshots/de/04-dark.png)

### Langzeit-Statistik

Zeiträume 7/14/30/90 Tage, alle oder frei wählbar. Kennzahlen-Kacheln (genutzte Tage, Tage ≥ 4 h, durchschnittliche Nutzung, gewichteter AHI/AI, Perzentile von Druck und Leckage, Ventilation) und Tagesverläufe mit Referenzlinien. Ein Klick auf einen Tag öffnet ihn.

![Langzeit-Statistik](docs/screenshots/de/06-overview.png)

### Daten-Tabelle und Datenprüfung

Sortierbare Tabellen für Tage, Sessions, Ereignisse, Atemzüge, Einstellungen (alle Programme nebeneinander), Einstellungsverlauf, Geräteereignisse und Fehlerprotokoll. Die **Datenprüfung** kontrolliert Struktur und Prüfsumme jeder Datei (CRC32 bei `.tgt`), listet Hinweise beim Import, gleicht den Geräte-AHI mit den Einzelereignissen ab (Selbsttest) und zeigt, wo personenbezogene Daten vorkommen.

![Tabelle der Tageswerte](docs/screenshots/de/07-table-days.png)
![Datenprüfung](docs/screenshots/de/08-data-check.png)
![Einstellungen](docs/screenshots/de/09-settings.png)

### Exporte

| Format | Inhalt |
|---|---|
| OSCAR `Summary.csv` / `Sessions.csv` / `Details.csv` | OSCAR-kompatible Spalten; eine abschließende Kommentarzeile nennt das Programm |
| Statistik-JSON | alles maschinenlesbar, mit Objekt `generator` (Name, Version, Repository, Lizenz) |
| Statistik-CSV | eine Zeile je Tag; die erste Zeile nennt das Programm |
| Markdown-Bericht | lesbarer Bericht, Kopf- und Fußzeile nennen das Programm |
| PDF-Bericht | Kennzahlen-Tabellen und die sichtbaren Kurven; jede Fußzeile verlinkt das Repository |
| Detail-Tagesbericht (PDF) | je Stunde eine A4-Seite mit allen Kanälen der gewählten Nacht, ohne Tabellen |
| Drucken | Druckansicht des Browsers mit Fußzeile zum Programm |

**Jeder Export nennt Programmname, Version und einen Link zu diesem Repository.** Im Export-Dialog wählen Sie Zeitraum und Datenschutzoptionen; Seriennummer, Diagnose und Körpergröße bleiben draußen, solange Sie sie nicht anhaken.

![Export-Menü](docs/screenshots/de/10-export-menu.png)
![Export-Dialog](docs/screenshots/de/11-export-dialog.png)
![PDF-Bericht, Seite 1](docs/screenshots/de/12-pdf-report.png)

### Sprache, Über, Hilfe

Oberfläche auf Deutsch und Englisch, jederzeit umschaltbar; Exporte folgen der Oberflächensprache (OSCAR-Spaltenköpfe bleiben aus Kompatibilitätsgründen englisch). **Über** zeigt Version, Lizenz, Vibecoding-Hinweis, Haftungsausschluss und Gesundheitsdaten-Hinweis. **Hilfe** öffnet die Anleitung auf [Deutsch](help/de.html) oder [Englisch](help/en.html).

![Über-Dialog](docs/screenshots/de/13-about.png)

## Desktop-App (Windows und macOS)

Zusätzlich zur Browser-Version gibt es dieselbe Anwendung als eigenständiges Programm – ohne Browser, vollständig offline, mit identischen Funktionen. Unter der Haube ist es eine Electron-Hülle um die unveränderte App.

- **Beziehen:** im Repository auf GitHub im Bereich **Releases**: die neueste Version wählen und `atemAPNOE-<Version>-universal.dmg` (Intel- und Apple-Silicon-Macs) bzw. `atemAPNOE-Setup-<Version>.exe` (Windows) herunterladen. Selbst bauen: `npm run dist:mac` (macOS) bzw. über den Workflow (Windows); manuelle Workflow-Läufe hinterlegen zusätzlich herunterladbare Artefakte unter *Actions*.
- **Warum unsigniert?** Beim ersten Start prüfen macOS und Windows, ob ein Programm eine **digitale Signatur** trägt – eine Art Ausweis des Herausgebers. Apple und Microsoft stellen solche Ausweise nur gegen Jahresgebühr und Identitätsprüfung aus (Apple rund 99 US-Dollar im Jahr, Windows-Zertifikate ebenfalls kostenpflichtig). Dieses private Projekt kauft keinen. Die Warnung bedeutet deshalb **nicht**, dass ein Schadprogramm gefunden wurde – nur, dass das System den Herausgeber nicht kennt. Bestätigen Sie das Öffnen daher nur, wenn Sie die Datei von Ihrer eigenen GitHub-Seite geladen oder selbst erzeugt haben.
- **Start unter macOS:** Doppelklick auf die App. Ab macOS 15 (Sequoia): *Systemeinstellungen* → *Datenschutz & Sicherheit* → nach unten scrollen → **„Trotzdem öffnen“** → mit Passwort oder Fingerabdruck bestätigen. Auf älteren macOS-Versionen: App per Rechtsklick (bzw. <kbd>Ctrl</kbd> + Klick) → *Öffnen* → im Dialog erneut *Öffnen*. Nur beim allerersten Start nötig, danach öffnet die App ganz normal.
- **Start unter Windows:** Doppelklick auf das Setup. Im blauen Fenster „Windows hat Ihren PC geschützt“ auf **„Weitere Informationen“** und dann **„Trotzdem ausführen“** klicken; danach läuft die Installation und das Programm startet.
- **Archiv und Updates:** in der Desktop-App liegt das Geräte-Archiv im Profil der Anwendung, getrennt vom Browser; ein vorhandenes Browser-Archiv übernehmen Sie über die `.atemapnoe`-Sicherungsdatei. Automatische Updates gibt es nicht: eine neue Version ersetzt einfach das Programm, die Archivdaten bleiben.
- Schritt-für-Schritt für Einsteiger: [Benutzeranleitung – Desktop-App](help/de.html#desktop).

## Unterstützte Daten und Grenzen

- Getestet mit: **nur ResMed Stellar 150** (Format `22_STELLAR_150V4`). Andere ResMed-Geräte nutzen verwandte Formate und funktionieren eventuell teilweise – ungetestet. Das Stellar 150 exportiert seine Daten auf einen USB-Stick; andere ResMed-Geräte schreiben dieselbe Art Ordner auf eine SD-Karte.
- Liest `STR.edf`, `SCH/SEV/AEV.edf`, `DATALOG/*/{BRF,BRP,EVE,BBB,SAD}.edf`, `Identification.tgt`, `SETTINGS/*.tgt` und `ERRORLOG/`. Siehe [docs/FORMAT.md](docs/FORMAT.md) und die vollständige [Formatreferenz](docs/RESMED_STELLAR150_FORMAT_REFERENCE.md) (beide englisch, auch unabhängig von atemAPNOE nutzbar).
- Das Stellar 150 unterscheidet Apnoen nicht in obstruktiv/zentral; sie erscheinen als „Apnoe (nicht klassifiziert)“.
- Detailkurven gibt es nur für Nächte, die noch in `DATALOG` liegen.
- Das Gerät speichert keine Zeitzone; alle Zeiten sind Gerätezeit. Ein Nutzungstag läuft von 12 bis 12 Uhr.

## Datenschutz

- 100 % lokal: kein Server, kein CDN, keine Webfonts, keine Analyse. Eine Content-Security-Policy (`connect-src 'none'`) sperrt Netzwerkzugriffe; die automatischen Tests prüfen, dass der Code keine Netzwerk-APIs enthält.
- Ohne Archiv liegen Daten nur im Arbeitsspeicher und sind beim Schließen des Tabs weg. Nur Anzeige-Einstellungen (Sprache, Farbschema, Kurven) werden im `localStorage` gespeichert.
- Das Geräte-Archiv ist **freiwillig**. Es liegt **unverschlüsselt** im Browserprofil (IndexedDB) auf diesem Rechner; Chrome teilt diesen Speicher zwischen allen `file://`-Seiten (in der Desktop-App liegt das Archiv stattdessen im Profil der Anwendung). Sicherungsdateien enthalten alle Gesundheitsdaten und die Seriennummer – sicher aufbewahren.
- Seriennummer, Diagnose und Körpergröße sind in der Oberfläche maskiert und standardmäßig von Exporten ausgeschlossen.
- Die Demodaten und alle Screenshots in diesem Repository sind synthetisch.

## Architektur

Reines HTML, CSS und JavaScript – kein Build-Schritt, kein Framework, keine Module (damit es unter `file://` läuft). Zwei mitgelieferte Bibliotheken: [uPlot](https://github.com/leeoniya/uPlot) (Diagramme) und [jsPDF](https://github.com/parallax/jsPDF) (PDF), beide MIT.

```
index.html            Einstieg (CSP, Skript-Reihenfolge)
js/core/              Version, i18n, Hilfsfunktionen, State-Bus, Farbschema
js/i18n/en.js         englisches Wörterbuch (der deutsche Text ist der Schlüssel)
js/parser/            EDF/EDF+, .tgt, Fehlerprotokoll, Datenmodell des Exports
js/analytics/         Statistik, Downsampling
js/archive/           Geräte-Archiv: Prüfsummen, Vergleich, IndexedDB-/Speicher-Ablage, Sicherung (ZIP)
js/views/             Tagesansicht, Langzeit, Tabelle, Seitenleiste, Diagramme, Archiv-Oberfläche
js/exporters/         OSCAR-CSV, JSON/CSV/Markdown, PDF
electron/             Desktop-Hülle (Electron): atemapnoe://-Protokoll, Sandbox-Fenster
.github/workflows/    Desktop-Builds (macOS universal, Windows-Setup), Artefakte ohne Release
help/                 Benutzeranleitungen (de, en)
demo-data/            synthetischer Beispielexport
demo-data-parts/      synthetische Teil-Exporte für das Archiv (älter, anderes Gerät, verändert, Gerätedaten zurückgesetzt)
tools/                Demodaten-Generator, Screenshots, Versionsprüfung
tests/                Tests gegen die Demodaten
```

## Entwicklung und Tests

Für die Werkzeuge wird Node.js ≥ 18 benötigt (nicht für die Nutzung der App).

```sh
npm test                 # Parser, Statistik, Exporte, Übersetzungen, Datenschutzprüfungen, Archiv-Zusammenführung (Demodaten)
npm run demo             # demo-data/ und tests/demo-expected.json neu erzeugen
npm install && npx playwright install chromium
npm run screenshots      # docs/screenshots/{de,en} neu erzeugen
npm run check-version    # package.json, js/core/version.js und CHANGELOG stimmen überein
npm run desktop          # Desktop-App aus dem Quellcode starten (Electron)
npm run dist:mac         # universelles macOS-Programm (.dmg) bauen → out/
```

`index.html?i18n-debug` meldet in der Konsole jeden Oberflächentext ohne englische Übersetzung.

Hinweise für KI-Coding-Assistenten (Regeln, Aufbau, Konventionen, Checkliste): [AGENTS.md](AGENTS.md).

## Versionierung

[Semantic Versioning](https://semver.org/lang/de/). Die Version steht in `js/core/version.js` und `package.json`; Änderungen in [CHANGELOG.md](CHANGELOG.md); Releases werden als `vX.Y.Z` getaggt.

## Haftungsausschluss

Kein Medizinprodukt. Bereitgestellt „wie besehen“, ohne jede Gewähr; jede Haftung ist ausgeschlossen, soweit gesetzlich zulässig. Siehe [DISCLAIMER.md](DISCLAIMER.md).
ResMed, Stellar, AirSense, AirCurve, Lumis und Astral sind Marken der ResMed Ltd. Dieses Projekt steht in keiner Verbindung zu ResMed oder OSCAR.

## Lizenz

[The Unlicense](LICENSE) – gemeinfrei. Mitgelieferte Bibliotheken behalten ihre MIT-Lizenz, siehe [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
