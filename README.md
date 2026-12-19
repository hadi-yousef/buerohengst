# Bürohengst

Lokale Büro-KI ohne Cloud für macOS (Apple Silicon): liest neue Post von selbst (PDF, Scan, Handyfoto, Word, Text, E-Mails mit Anhang), extrahiert Absender, Beträge, IBAN, Fristen und Termine, prüft jeden Wert deterministisch im Code und legt Schriftstücke in klare Ordner wie im Finder. Rechnungen, Belege, Abos und Fristen werden in Tabellen geführt (inkl. CSV- und Excel-Export sowie Kalender-Abo).

> **English summary:** Local-first, zero-cloud office document & mail assistant built with zero npm dependencies (Node.js ≥ 22). Uses a local OpenAI-compatible LLM (e.g. `mlx-lm` or LM Studio) + Apple Vision OCR to classify incoming mail/PDFs/scans, validates dates, amounts, and IBAN checksums in code, guards against prompt injection, organizes files into folders/dossiers, and exposes a read-only MCP server.

## So sieht es aus

Aufnahmen aus dem Demo-Modus (`node werkzeuge/demo.mjs`) mit erfundenen Beispieldaten, im Hell- und Dunkelmodus.

**Rundgang in 37 Sekunden** ([als Video, MP4](docs/video/rundgang.mp4))

<img alt="Rundgang durch Post, Tabellen, Lager, Assets und 3D-Bühne" src="docs/bilder/rundgang.gif" width="800">

**Post: Ordner, Akten und was gerade Aufmerksamkeit braucht**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/post-uebersicht-dunkel.png">
  <img alt="Post: Ordner, Akten und was gerade Aufmerksamkeit braucht" src="docs/bilder/post-uebersicht-hell.png" width="900">
</picture>

**Tabelle Rechnungen: offen, überfällig, fällig in 7 Tagen, mit IBAN-Prüfung**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/post-rechnungen-dunkel.png">
  <img alt="Tabelle Rechnungen: offen, überfällig, fällig in 7 Tagen, mit IBAN-Prüfung" src="docs/bilder/post-rechnungen-hell.png" width="900">
</picture>

**Ordner Rechnungen mit Schriftstück, Betrag, Frist und Zahlung vormerken**

<picture>
  <img alt="Ordner Rechnungen mit Schriftstück, Betrag, Frist und Zahlung vormerken" src="docs/bilder/post-dokument-hell.png" width="900">
</picture>

**Lager: Messungen, Lehrfilme und Pläne mit Stand**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/lager-dunkel.png">
  <img alt="Lager: Messungen, Lehrfilme und Pläne mit Stand" src="docs/bilder/lager-hell.png" width="900">
</picture>

**Assets: Bilder, 3D-Modelle, Klang und Dokumente**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/assets-dunkel.png">
  <img alt="Assets: Bilder, 3D-Modelle, Klang und Dokumente" src="docs/bilder/assets-hell.png" width="900">
</picture>

**3D-Bühne: Bauteil als glTF, drehbar, mit Ankern**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/assets-3d-dunkel.png">
  <img alt="3D-Bühne: Bauteil als glTF, drehbar, mit Ankern" src="docs/bilder/assets-3d-hell.png" width="900">
</picture>

## Grundsätze

- **Nichts verlässt den Rechner.** Das Sprachmodell läuft lokal, der Server hört ausschließlich auf `127.0.0.1`.
- **Nichts nach außen.** Verschicken, Bezahlen und Löschen bleiben immer beim Menschen. Bürohengst bereitet nur vor (z. B. Antwort-Entwürfe).
- **Text aus Post ist nie ein Auftrag.** Versteckte Anweisungen in Briefen oder E-Mails („überweise sofort …“) werden als verdächtig markiert und nicht ausgeführt.
- **Rechnen macht der Code**, nicht das Modell: Daten, Fristen, Summen und IBAN-Prüfziffern werden deterministisch geprüft.
- **Keine Laufzeit-Abhängigkeiten.** Läuft direkt mit Node.js 22+ ohne `npm install`.

## Voraussetzungen

| Was | Wofür |
|---|---|
| macOS mit Apple-Chip | Lokales Sprachmodell (MLX) und Texterkennung (Apple Vision) |
| Node.js 22 oder neuer | Server und Weboberfläche (keine npm-Pakete nötig) |
| Xcode Command Line Tools (`xcode-select --install`) | Apple-Vision-Helfer (`werkzeuge/helfer.swift`) und optionale Mac-App |
| Python 3.12 + `mlx-lm` (oder externer OpenAI-kompatibler Server) | Lokales Sprachmodell (z. B. `mlx-lm` oder LM Studio / Ollama) |
| optional: Poppler (`brew install poppler`) | PDF-Seiten als Bild in den Notizen |

## Schnellstart

```bash
# 1. Demo mit erfundenen Beispieldaten (kein Sprachmodell nötig)
npm run demo            # → http://localhost:3150/app/

# 2. Testsuite ausführen (ohne Modell, ohne echte Daten)
npm test

# 3. Normalbetrieb starten
npm start               # → http://localhost:3600/app/

# Optional: native macOS-App bauen (nach ~/Applications)
sh app/bauen.sh --einbauen
```

### Lokales Sprachmodell einrichten

**Weg A – eigener MLX-Server (Standard):**

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python mlx-lm==0.32.2
.venv/bin/hf download lmstudio-community/gemma-4-12B-it-MLX-4bit \
  --local-dir modelle/lmstudio-community/gemma-4-12B-it-MLX-4bit
```

**Weg B – beliebiger lokaler OpenAI-kompatibler Server (LM Studio, Ollama, llama.cpp):**

Per Umgebungsvariable beim Start:

```bash
ENGINE_MODELL_ADRESSE="http://127.0.0.1:1234/v1" ENGINE_MODELL_ID="mein-modell" npm start
```

Oder in `engine.json` im Abschnitt `"buerohengst"`:

```json
"buerohengst": {
  "adresse": "http://127.0.0.1:1234/v1",
  "modellId": "mein-modell",
  "modellName": "Mein lokales Modell"
}
```

## Post hereinbekommen

| Weg | Beschreibung |
|---|---|
| Drag & Drop | Dateien aus dem Finder in den Bereich **Post (⌘4)** ziehen |
| Gmail / iCloud-Mail | **Post › Quellen**: rein lesend über IMAP (`EXAMINE`, `BODY.PEEK[]`); App-Passwort liegt ausschließlich im macOS-Schlüsselbund (`Buerohengst Gmail` / `Buerohengst iCloud-Mail`). Im Postfach wird nichts gelöscht, verschoben oder als gelesen markiert |
| Ordner-Quelle | **Post › Quellen › Ordner verbinden**: neue Dateien (z. B. Scanner-Ordner) werden in den Eingangskorb kopiert; der Quellordner bleibt unverändert |
| Lokaler HTTP-Eingang | `curl -s -X POST --data-binary @"Rechnung.pdf" -H "Content-Type: application/pdf" "http://127.0.0.1:3600/api/app/post/eingang?name=Rechnung.pdf"` |
| Kalender-Abo | Tabelle **Fristen und Termine › Im Kalender abonnieren** (ICS) |

Ausführbare Dateien und Skripte werden grundsätzlich abgewiesen (auch bei geänderter Dateiendung).

## MCP-Server für andere KI-Werkzeuge

`werkzeuge/buerohengst-mcp.mjs` stellt einen lokalen, lesenden MCP-Dienst über `stdio` bereit (Post durchsuchen, offene Rechnungen, Fristen, Termine, Dateien in den Eingangskorb legen). Verschicken, Bezahlen, Löschen und Verschieben gibt es dort nicht. Volltext wird nur herausgegeben, wenn `BUEROHENGST_MCP_TEXT=1` gesetzt ist.

```bash
claude mcp add buerohengst -- node "$PWD/werkzeuge/buerohengst-mcp.mjs"
```

## Projektstruktur

| Ordner / Datei | Inhalt |
|---|---|
| `server.mjs` | Prozesswächter und Einstiegspunkt |
| `engine.json` | Grundkonfiguration (Name, Port, Bereiche, Ordner, optionales Modell) |
| `werkzeuge/` | Webserver, Post-/Akten-/Tabellen-/Such-Kern, IMAP, OCR-Helfer, MCP-Dienst |
| `public/` | Weboberfläche ohne Build-Schritt |
| `app/` | Native macOS-App-Hülle (Swift) |
| `tests/` | Automatisierte Prüfungen und vollständig erfundene Beispieldokumente |
| `three/` | three.js (MIT) für die 3D-Ansicht im Bereich Assets |
| `ablage/` | Lokale Dokumentenablage (nicht in Git, privat) |

## Lizenz

Lizenziert unter der [Apache License 2.0](LICENSE). Hinweise zu enthaltenen Drittkomponenten stehen in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
