# Slate

**Eine lokale, agentenfähige Design-Canvas** – mein eigener Ersatz für Figma, Paper und Bild-Canvas-Tools,
gebaut auf [tldraw](https://tldraw.dev) 5.7 mit Vite, React 19 und TypeScript.

*A local, agent-first design canvas: every action in the UI is also an MCP tool, so Claude Code and
Codex can read, edit, generate on and "see" the board – using existing subscriptions instead of paid API keys.*

![Slate – Canvas mit Generieren-Karten, Marken-Kit und Guidelines](docs/screenshot.png)

## Was Slate kann

- **Figma-artige Oberfläche** auf tldraw: Rahmen, Ebenen, Design-Inspector, Bereiche, Notizblöcke,
  Dark/Light-Theme, PNG/SVG-Export.
- **Agent-first:** Der komplette Canvas ist als **MCP-Server** (`bin/slate-mcp.mjs`) und **CLI**
  (`bin/slate.mjs`) erreichbar – lesen, ändern, Screenshots „sehen“, generieren. Ohne offenen Tab
  arbeitet der Server in einem unsichtbaren Headless-Tab.
- **Generieren-Karten** (Node-Pipeline): Referenzen und Prompts verbinden, Bilder über **GPT Image
  (Codex CLI)** oder **Nano Banana (Antigravity)**, Vektoren über **Claude Code** erzeugen – über die
  vorhandenen Abos, ohne API-Keys. Karten behalten ein Gedächtnis, Ketten laufen nacheinander.
- **Agent-Karten & Chat:** T3-Code-Threads direkt auf dem Canvas, mit Board-Kontext (Auswahl,
  Referenzen, Marken-Kit).
- **Marken-Kit & Brand Brain:** Paletten, Typo, Logos, Sparten, Design-Tokens als CSS
  (`/api/brands/<kit>/tokens.css`) und Export-Paket für Website-Repos.
- **Taste → Brand Guidelines:** Aus Referenzen wird die Marken-DNA gelesen und als feste,
  17–22-seitige Guidelines-Karte gerendert (`docs/taste-guidelines.md`).
- **Effekt-Studio:** prozedurales Dither / Edge-ASCII / Offset / Motion Blur / Korn im Browser.
- **Inspiration:** Pinterest-Boards (öffentliche Feeds) und macOS-Zwischenablage-Verlauf als Bildquelle.
- **Design in Code:** HTML-Seiten und SVG-Logos als live Ebenen auf dem Canvas.

> Slate ist ein persönliches Werkzeug: Es läuft nur lokal (127.0.0.1), ist auf macOS getestet und
> UI-Texte sind deutsch. Board-Daten, Assets und Marken-Kits liegen gitignored im Projektordner.

## Start

Node.js ab 22.12 verwenden.

```sh
npm ci
npm run app   # Alltag: Production-React, deutlich flüssiger auf dem Canvas
npm run dev   # Entwicklung: Hot-Reload, React-Dev-Build
```

[Slate öffnen](http://127.0.0.1:7400). Das Standardboard heißt `brand`. Über die Board-Auswahl oder `?board=<name>` lässt sich ein anderes öffnen. Board-Namen dürfen Kleinbuchstaben, Zahlen, Bindestriche und Unterstriche enthalten.

Board-Dokumente liegen als formatierte JSON-Dateien unter `boards/<name>.json`. Uploads landen unter `assets/<board>/`, Marken-Kits unter `brands/<kit>.json`, die Pinterest-Abgleiche unter `inspiration/inspiration.json` (alles gitignored). Die Kamera und Auswahl speichert der Browser pro Board in `localStorage`. Änderungen an Board-Dateien werden im geöffneten Board automatisch geladen.

### Per Klick starten (macOS)

- Optional ein eigener Launcher (z. B. ein AppleScript-Applet in `~/Applications/`), der
  `bin/slate-open.sh` aufruft: startet den Server im Hintergrund, falls er nicht läuft, und öffnet
  das Board `brand` im Standardbrowser.
- Terminal: `npm run open [-- <board>]` (starten + öffnen), `npm run stop` (Server beenden).
  Der Launcher startet `npm run app`; mit `SLATE_DEV=1` stattdessen `npm run dev`.
- Bilder lädt der Canvas in der angezeigten Größe: `/assets/…png|jpg?w=<128…2048>` liefert eine
  verkleinerte Kopie (macOS `sips`, Cache in `$TMPDIR/slate-thumbs/`, Originale bleiben unberührt).
  Export, Kopieren und `?capture=1` nutzen immer das Original.
  `SLATE_BROWSER="Safari" npm run open` öffnet in einem bestimmten Browser.
- Server-Log: `~/Library/Logs/slate-dev.log`. Der Server läuft weiter, bis `npm run stop` oder
  Abmelden/Neustart.

## Boards verwalten

Datei-Pill → Boards: jede Zeile zeigt die letzte Änderung, ⋯ öffnet Größe/Bilder und
**Umbenennen**, **Duplizieren**, **Löschen** (mit Rückfrage; Toast mit „Rückgängig“). Gelöschte
Boards landen samt Bildern in `.trash/boards/` – „Papierkorb“ im Menü stellt sie wieder her
(belegter Name → `<name>-2`) oder löscht endgültig. Bilder, die ein anderes Board oder ein
Marken-Kit nutzt, bleiben liegen; verbundene Pinterest-Boards pausieren mit und kommen beim
Wiederherstellen zurück. Umbenennen verschiebt `assets/<board>/` und schreibt alle Verweise
(andere Boards, Marken-Kits, Pinterest) um; offene Tabs folgen dem neuen Namen. `brand` lässt
sich nur duplizieren.

## Lokale API

| Methode und Pfad | Verhalten |
| --- | --- |
| `GET /api/boards` | Liste der gespeicherten Board-Namen |
| `GET /api/boards/:name` | tldraw-Dokument-Snapshot oder `404` |
| `PUT /api/boards/:name` | Speichert `{ document, clientId }` atomar |
| `GET /api/board-admin` | Boards mit Größe, Bildern, Pinterest-Quellen, letzter Änderung, Schutz – plus Papierkorb (Header `x-slate-boards: 1`) |
| `POST /api/board-admin/{rename,duplicate,delete,restore,purge}` | `{ from, to }` · `{ from, to }` · `{ name }` · `{ id, as? }` · `{ id }` (`"all"` leert den Papierkorb). Bilder, Marken-Kit- und Pinterest-Verweise ziehen mit; `brand` ist geschützt (`403`) |
| `POST /api/assets/:board` | Nimmt Dateibytes und den Header `x-filename` an. Antwort enthält `{ src }`. |
| `POST /api/exports/:board/:filename` | Speichert einen PNG- oder SVG-Export unter `exports/<board>/`. |
| `GET /assets/:board/:file` | Liefert die gespeicherte Datei |
| `POST /api/bridge/:board` | Führt `{ cmd, args, tab? }` im offenen Tab des Boards aus (Agent-Bridge; ohne `tab` der neueste normale Tab, sonst ein unsichtbarer Agent-Tab). Antwort `{ ok, result, error, tab }` |
| `GET /api/bridge/:board/status` | `{ connected, tabs: [{ tab, agent, at }] }` – welche Tabs für das Board offen sind |
| `POST /api/generate/:board` | Reiht `{ prompt, refs, aspect, n, mode, colors, transparent? }` ein (`mode`: `image` oder `svg`; `transparent`: nur das Motiv, PNG mit Alpha bzw. SVG ohne Fläche). Antwort enthält `{ jobId }`. |
| `GET /api/generate/jobs/:id` | Status, Laufzeit, Fortschritt, Fehler, `warning` (z. B. „Nicht transparent“) und Bild-URLs mit Abmessungen. |
| `POST /api/generate/jobs/:id/cancel` | Bricht den Auftrag ab. |
| `GET /api/brands` · `GET /api/brands/:kit` | Marken-Kits bzw. ein Kit (Paletten, Presets, Typografie, Logos) mit `ETag` |
| `PUT /api/brands/:kit` | Speichert ein Kit; `If-Match: <ETag>` (oder `If-None-Match: *` für neu), sonst `412` |
| `GET /api/brands/:kit/tokens.css` | Design-Tokens des Kits als CSS-Variablen (für die Website) |
| `GET /api/inspiration[?board=]` | Verbundene Pinterest-Boards mit Zählern, letztem Abgleich, Besitzer und Titelbild |
| `POST /api/inspiration/sources` | `{ url, board, frame?, pollMinutes? }` verbindet ein öffentliches Pinterest-Board |
| `PATCH /api/inspiration/sources/:id` | `{ url?, enabled?, frame?, pollMinutes? }` – `url` verknüpft neu (umbenanntes Board), `enabled: false` pausiert |
| `DELETE /api/inspiration/sources/:id` | Abgleich beenden (Bilder auf dem Canvas bleiben) |
| `POST /api/inspiration/sync[/:id]` | Sofort abgleichen |
| `GET /api/inspiration/discover?user=` | Öffentliche Boards eines Pinterest-Nutzers (aus seinen neuesten Pins), `connected` = Quellen-ID |
| `GET /api/inspiration/images[?source=&board=]` | Alle geladenen Pins (neueste zuerst) mit Asset-URL, Größe, Titel, Link |
| `GET /api/clipboard` | Zwischenablage-Verlauf: `{ available, enabled, watching, keepDays, entries }` (Header `x-slate-clipboard: 1`) |
| `PATCH /api/clipboard` | `{ enabled }` pausiert bzw. startet das Beobachten |
| `DELETE /api/clipboard[/:id]` | Liste leeren bzw. ein Bild entfernen |
| `POST /api/clipboard/:id/import` | `{ board }` kopiert das Bild nach `assets/<board>/` → `{ src, w, h, name, mimeType }` |
| `GET /api/clipboard/files/:file` | Bilddatei (nur für Slate selbst, `Cross-Origin-Resource-Policy: same-origin`) |
| `GET /api/chat/threads` | T3-Code-Threads von Slate und benachbarten Projekten (für das Chat-Panel) |
| `GET /api/chat/threads/:id?messages=n` | Verlauf eines Threads |
| `POST /api/chat/threads/:id/messages` | `{ text, context? }` an einen Thread senden (läuft er gerade, als nächster Schritt) |
| `POST /api/chat/threads` | `{ text, project?, context?, title? }` startet einen neuen Thread (Titel sonst aus der Nachricht) |
| `GET /fonts/geist.css` | Geist Sans / Serif / Mono für HTML-Elemente (mit CORS) |

`npm run typecheck` prüft TypeScript. `npm run build` baut das Frontend.

## CLI (für Agents und dich)

Befehle laufen im offenen Browser-Tab des Boards; ist keiner offen, öffnet die CLI ihn.
Änderungen werden wie normale Bearbeitungen gespeichert.

```sh
npm run slate -- help
npm run slate -- add frame "Inspiration" --w 1600 --h 1000 --fill "#FFFFFF"
npm run slate -- add rect --w 320 --h 160 --radius 12 --fill "#0D99FF" --frame Inspiration
npm run slate -- add image ./bild.png --frame Inspiration --w 600
npm run slate -- add note "Idee …" --frame Inspiration --color "#C9A227"
npm run slate -- add text "meine-marke.de" --font serif --size xl --color "#0F172A"
npm run slate -- color "#0D99FF" <id> <id>       # Füllung bzw. Textfarbe setzen
npm run slate -- brand palette extract <image-id> # Palette aus einem Canvas-Bild speichern
npm run slate -- add html ./logo.svg --frame Logo --w 600 --h 600
npm run slate -- list
npm run slate -- export Inspiration --format svg --scale 2
npm run slate -- shot Inspiration -o out.png      # schnell, über tldraw-Export
npm run slate -- shot Logo --real                 # echte Darstellung inkl. HTML (Headless-Chromium)
npm run slate -- board info                       # Boards + Papierkorb (läuft ohne Tab)
npm run slate -- board rename alt neu · board copy brand brand-variante
npm run slate -- board rm <name>                  # in den Papierkorb
npm run slate -- board restore <id> [--as name] · board purge <id> | --all
npm run slate -- notes                             # Notizblock: Notizen mit IDs und Bilddateien
npm run slate -- notes add "Idee …" --ref ./skizze.png --ref <bildId>   # neue Notiz (Bilder optional)
npm run slate -- notes attach <notizId> clip:1 · notes set <notizId> "Text" · notes fold|unfold <notizId> · notes rm <notizId>
npm run slate -- notes card · notes generate <notizId> [--card <kartenId>]
npm run slate -- notes Logo · notes add "Idee" --pad Logo · notes move <notizId> Logo · notes pad new|rename|rm
npm run slate -- area · area add "Logo" --notes · area rename Logo "Wappen" · area mark <rahmen> · area focus Logo · area rm Logo
```

Standard-Board: `brand` (oder `--board <name>` / `SLATE_BOARD`). Screenshots ohne `-o` landen in
`.screenshots/`. Für `--real` einmalig: `npx playwright-core install chromium-headless-shell`.
`--headless` (oder `SLATE_HEADLESS=1`) nutzt statt deines Browsers einen unsichtbaren Tab, falls
das Board nirgends offen ist.

## MCP-Server (Claude Code / Codex)

`bin/slate-mcp.mjs` stellt die CLI als native Tools bereit (stdio, ohne SDK, wie Paper):
`list`, `shot` (Bild direkt im Tool-Ergebnis), `add_*`, `update`, `color`, `extract_palette`, `rm`, `export`,
`remove_background`, `generate`, `add_node`, `connect`, `ref`, `node`, `node_set`, `run`,
`run_status`, `runs`, `chain`, `place`, `brand*`, `inspiration` (auch `action: images`),
`clipboard` (list/place/remove/clear/pause/resume), `board_manage` (info/rename/duplicate/delete/restore/purge),
`notes` (list/add/attach/update/remove/card/generate/pad_new/pad_rename/pad_remove, `pad`), `area` (list/add/rename/mark/focus/remove)
– jedes mit optionalem `board`.
Ist das Board in keinem Browser offen, öffnet der Server einen **unsichtbaren Tab** (Headless-
Chromium, `?agent=1`) – dein Browser wird nie geöffnet; läuft der Slate-Server nicht, startet er
ihn im Hintergrund. Der unsichtbare Tab schließt sich nach 10 Min. ohne Befehle (30 s, sobald du
das Board selbst offen hast), nie während einer Generierung. `run`/`generate`/`chain` warten auf
das Ergebnis (Fortschritt als MCP-Progress) und liefern Bilder, Dateipfade und Hinweise
(`warnings`). `run` mit `chain: true` startet alle Vorgänger zuerst. `node` zeigt den Kettenhinweis als
`stale`. Mit `wait: false` kommt sofort eine `runId` für `run_status`.

Einrichten (Pfade an den eigenen Checkout anpassen):

```sh
# Claude Code – je Projekt, das mit Slate arbeitet, Scope „local“
claude mcp add slate --scope local -- node /pfad/zu/slate/bin/slate-mcp.mjs
```

```toml
# Codex – global in ~/.codex/config.toml (projektbezogene Einträge lädt Codex nicht)
[mcp_servers.slate]
command = "node"
args = ["/pfad/zu/slate/bin/slate-mcp.mjs"]
tool_timeout_sec = 900   # Generierungen dauern Minuten
startup_timeout_sec = 20
```

Prüfen: `claude mcp get slate` bzw. in Codex `/mcp`. Logs gehen auf stderr (`[slate-mcp] …`).

## HTML-Elemente

Das Shape `html` zeigt eine HTML- oder SVG-Datei aus `assets/` in einer Sandbox (eigene Scripts
erlaubt, kein Zugriff auf Slate). Doppelklick macht den Inhalt bedienbar. Fonts einbinden mit
`<link rel="stylesheet" href="/fonts/geist.css">` und `font-family: 'Geist' | 'Geist Serif' | 'Geist Mono'`.
Datei auf der Festplatte geändert → `npm run slate -- reload <id>` lädt das Element neu.

Für Website-Konzepte, Brand-Guidelines und Icons kannst du Code direkt platzieren und über dieselbe Ebene weiterbearbeiten. Das Marken-Kit liefert CSS-Variablen unter `/api/brands/<kit>/tokens.css`.

```sh
npm run slate -- add html --title "Briefbogen" --size a4 --html '<h1>Briefbogen</h1>'
npm run slate -- html write <id> briefbogen.html
cat briefbogen.html | npm run slate -- html write <id> -
```

Inline-HTML liegt unter `assets/<board>/<titel>.html`. Bei gleichem Titel wird eine Nummer angehängt. `--w` und `--h` überschreiben die Formatvorgabe einzeln. Desktop 1440×900, Tablet 834×1112, Mobile 390×844, Slide 1920×1080, A4 1240×1754, Square 1080×1080, Icon 1024×1024. MCP bietet `add_html` mit `file` oder `html` und `html_write` mit `id` und `html`.

## Taste · Marken-DNA → Brand Guidelines

Aus Marken-Referenzen (Case Studies, Poster, Pins, PDFs) liest der Agent die **Marken-DNA** – Haltung,
Bildsprache, Zeichen-Bauweise, Typo, Farbe, Komposition – und überträgt sie auf unsere Marke: Bauweise
der Referenz, Inhalt und Motiv von uns. Ergebnis ist immer dieselbe **Guidelines-Karte**: ein Rahmen
„Guidelines · <Titel>“ mit Seiten 1600 × 900 (16:9), vier pro Reihe – 16 Seiten + Anhang A für den Zweck
`marke`, fünf weitere (Primitives, Buttons, Komponenten, Hero, Sektion) für `website`. Spec:
`docs/taste-guidelines.md`, Skill: `skills/slate-taste`.

**Von Hand:** Bilder auswählen → **Taste** in der Leiste darunter (oder im Bilder-Panel). Rechts
erscheint eine Agent-Karte, verbunden mit den Bildern, der Auftrag steht im Eingabefeld. Modell wählen,
Enter. Der Agent fragt nach Zweck, Motiv und ob er Bilder generieren darf, füllt die Taste und legt die
Guidelines aufs Board. Agenten: `taste open <bild-id…>` öffnet dieselbe Karte.

```sh
npm run slate -- taste new marke --title "Gestochen und bewegt" --ref <bild-id|datei|clip:n|url>… \
  --purpose marke[,website] --motif "Fuchs als Wappentier" [--whole]
npm run slate -- taste work marke [--visuals 2-4]   # Werkstatt: Karten für Zeichen + Key Visuals
npm run slate -- taste check marke                  # prüft und rendert jede Seite (Screenshots)
npm run slate -- taste place marke                  # Guidelines-Rahmen aufs Board / aktualisieren
npm run slate -- taste kit marke [--kit name]       # ins Marken-Kit (nur nach OK)
npm run slate -- taste read marke | taste list
```

- **Daten:** `assets/<board>/taste/<slug>/taste.json` (Format: `shared/tasteGuide.ts`, Beispiel mit allen
  Feldern: `vendor/taste-guidelines/example/taste.json`), Zeichen als SVG in `marks/` oder als
  `/assets/<board>/…`-URL (Werkstatt-Ergebnisse), eigenes HTML für freie Seiten (04, 14, 15, 16, 20, 21)
  in `pages/`. `{{…}}` markiert Platzhalter, die Karte unterstreicht sie gepunktet.
- **Inhalt** kommt aus dem Notizblock **„Marke · Inhalt“** (Name, Initialen, Angebot, Rolle, Zielgruppe,
  Claims, Leistungen, Ablauf, Kontakt als Zeilen „Feld: Wert“). `taste new` legt ihn mit Vorlage an,
  wenn er fehlt; `check` meldet Inhalte, die dort nicht stehen und nicht als Platzhalter markiert sind.
- **Vorlage:** `vendor/taste-guidelines/` (Seitenrahmen nach „Basic Brand Guidelines“ von Reserve, Carlo
  Santi und Lauren Palma, CC BY 4.0 – Namensnennung im Fuß jeder Seite). `check` und `place` bauen daraus
  eine eigenständige `index.html` (CSS, Skript, Daten, Zeichen eingebettet; lädt nur von Slate);
  `index.html?page=05` zeigt eine Seite.
- **Schriften** nur Geist, Geist Serif, Geist Mono; die Schrift der Referenz wird zugeordnet (`type[].from`).
- **`check`:** `ok` (nichts kaputt: Schema, Dateien, Kontrast Schrift/Grund ≥ 4,5 : 1), `complete` (keine
  Seite wartet auf Inhalt, keine Platzhalter), `warnings` (fehlende Teile, Text-Überlauf, zu weite
  viewBox, Text statt Pfaden im SVG …) und `files` – Screenshots jeder Seite in
  `.screenshots/taste/<board>-<slug>/`.
- **`place`** behält von Hand verschobene Seiten; neue Seiten weichen ihnen aus.
- **`work`** legt den Bereich „Werkstatt · <Titel>“ an: SVG-Karten für Wortmarke, Monogramm und
  Bildzeichen (Claude Opus 5.5, Mittel, 3 Varianten, Gedächtnis an) und PNG-Karten für Key Visuals, alle
  mit den Referenzen verbunden und mit Prompts aus der DNA. Gestartet wird erst nach OK (`run`).
- **`kit`** übernimmt Palette mit Rollen (Tokens `--color-ground`, `--color-ink` … für die Hauptpalette),
  Typo-Rollen, Zeichen als Logos (`/assets/<board>/taste-<slug>-<art>.svg`), das Preset
  „Bildwelt · <Titel>“ und einen Taste-Eintrag. Im Marken-Kit führt **Taste → Zeigen** zum Rahmen.
- **Alte Taste-Leinwände** (Version 1, freie Pieces nach `vendor/extract-taste/`) bleiben lesbar:
  `read`, `check`, `place`, `kit` funktionieren wie bisher. Neu nur auf Wunsch:
  `taste new <slug> --source vorlage.png` (oder `--format canvas`).
- Alle Aktionen gibt es auch als MCP-Tool `taste` (`action`, `refs`, `purpose`, `motif`, `board` …).

## Generieren (Bild & SVG)

Generiert wird nur über deine Abos – kein API-Key, keine Zusatzkosten:

- **Bild (PNG):** ein Codex-Modell (Standard GPT‑6.2 Astra, Effort Mittel) schreibt das Briefing für das
  eingebaute ChatGPT-Bildtool (`codex login`). Das Bildmodell selbst wählt OpenAI – es ist dasselbe wie in
  der Codex-App. Bis zu fünf Referenzen gehen als Originaldateien an das Bildtool, weitere fließen über das Briefing ein.
- **SVG:** ein Agent zeichnet den Vektorcode – Standard Claude Opus 5.5, Effort Mittel (`claude -p` mit deinem
  Claude-Login), wahlweise ein Codex-Modell.

Modell und Effort stellst du pro Karte in der Zeile unter Format/Anzahl ein. Daneben:

- **Gedächtnis** (an, Symbol mit Punkt = Sitzung läuft): der nächste Lauf setzt die Sitzung des Agenten fort.
  Ein kurzer Prompt wie „Adler schlanker“ verändert dann das letzte Ergebnis, statt neu anzufangen.
  Ausschalten beginnt neu.
- **Selbstkontrolle** (nur Bild, Auge): der Agent prüft jedes Bild gegen das Briefing und generiert einmal neu,
  wenn etwas klar nicht passt – dauert länger.

Aufträge laufen nacheinander (fünf Minuten, plus drei je weiterem PNG, plus zwei mit Selbstkontrolle).
Ergebnisse liegen in `assets/<board>/`, daneben je eine `.json` mit Prompt, Modell und dem Briefing, das der
Agent tatsächlich ans Bildtool geschickt hat. Alle Codex-Bilder liegen außerdem in `~/.codex/generated_images/`.

**Verlauf** (linke Leiste, Uhr-Symbol): alles, was auf dem Board generiert oder von Agenten angelegt wurde –
Läufe mit Prompt, Modell, Briefing und Einstellungen, Taste-Extraktionen, HTML-Entwürfe, Freisteller,
Paletten. Einträge sind eingeklappt; aufgeklappt: Bilder, Abschnitte zum Kopieren, „Karte zeigen“,
„Platzieren“, „Im Finder“. Agenten: MCP `history`, CLI `npm run slate -- history [--kind generate|taste|agent]`.

**Seitenleiste anpassen:** Rechtsklick auf die Symbole oben links (oder Slate-Menü → „Seitenleiste anpassen …“)
blendet Bereiche wie „Ebenen“ aus und wieder ein.

**Karte „Bild generieren“** (Toolbar → Generieren, oder Bild/Text auswählen → „Als Referenz“ /
„Als Prompt“):
- **Prompt** direkt in der Karte; verbundene Texte und Notizen kommen dazu (grüner Anschluss).
- **Referenzen** (lila Anschluss, bis 8): Bild per Linie verbinden – am runden Griff rechts neben
  einem ausgewählten Bild ziehen und irgendwo auf der Karte loslassen –, Datei auf die Karte
  ziehen, bei ausgewählter Karte einfügen (Cmd+V) oder „+“ → „Bild hochladen …“. × entfernt die
  Verbindung, das Bild bleibt. **Mehrere Bilder** markieren: der Griff zeigt die Anzahl und zieht
  von jedem einen Faden (geht auch für Agent-Karten). Aus dem Bilder-Panel: Karte auswählen →
  Bilder markieren → „Zur Karte“, oder Bilder direkt auf die Karte ziehen.
- **Preset** und **Palette** aus dem Marken-Kit, Format, Anzahl, **Bild/SVG** oben rechts.
- **Transparenter Hintergrund** (Schachbrett-Schalter zwischen Format und Anzahl): nur das Motiv,
  z. B. das Logo ohne Fläche – PNG mit Alphakanal bzw. SVG ohne Hintergrundfläche. GPT Image
  liefert echte Transparenz (getestet); liefert es doch eine einfarbige Fläche, stellt Slate sie
  lokal frei. Bleibt ein Bild deckend, zeigt die Karte „Nicht transparent“. Ergebnisse
  transparenter Läufe liegen auf einem Schachbrett. Auch als Preset-Einstellung („Hintergrund“).
- **Erst besprechen** (Sprechblase links neben „Generieren“): legt rechts neben der Karte eine
  **Claude-Karte** an (oder zeigt die schon verbundene) und schlägt die erste Nachricht vor – siehe
  „Claude-Karte“. Ältere Karten mit „Briefing läuft“ (Briefing im Chat-Panel) führen per Klick
  weiter in ihren Thread; jeder Start beendet das Briefing.
- **Ergebnisse** bleiben in der Karte (Verlauf ‹ › der letzten 12 Läufe). Klick wählt ein
  Ergebnis, Doppelklick (oder ⤢) öffnet die **Großansicht** mit dem gesendeten Prompt (← → blättert,
  Esc schließt). „Alle platzieren“ / Platzieren legt Ergebnisse auf den Canvas.
- **Ketten** – jedes Ergebnis lässt sich weiterentwickeln; die Folgekarte erscheint rechts daneben,
  verbunden, mit dem gewählten Bild als Referenz 1 (kleines Vorschaubild auf der Linie) und den
  Einstellungen der Karte. Der Kopf zeigt „Schritt 2, 3 …“.
  - **Weiter** (→): neue Karte, Prompt selbst schreiben (z. B. weitere Referenzen dazu).
  - **Varianten** (↻): neue Karte generiert sofort Variationen des Bilds.
  - **„Was soll sich ändern?“** unter den Ergebnissen: Änderung tippen + Enter → neue Karte mit
    „Überarbeite Referenzbild 1: …“ startet sofort (wirkt auf das gewählte Ergebnis).
  - Läuft eine Karte, deren Vorgänger noch keine Ergebnisse hat, generiert der Vorgänger zuerst.
    Eine von Hand gezogene Linie vom Ergebnis-Anschluss (rechts oben) liefert alle gezeigten Ergebnisse.
  - **Ganze Kette ausführen** (Verbindungs-Symbol im Kartenfuß) startet alle Vorgänger und die Karte
    in Abhängigkeitsreihenfolge neu (unabhängige Vorgänger gleichzeitig). Ein fest gewähltes Ergebnis
    rückt dabei auf dasselbe Ergebnis des neuen Laufs (Ergebnis 2 bleibt Ergebnis 2).
  - **Vorgänger neu generiert** erscheint nach einem neueren Ergebnis einer direkt verbundenen Karte.
    Ein erfolgreicher neuer Lauf der Folgekarte löscht den Hinweis.
- **Prompt-Karte**: wiederverwendbarer Text, per Linie an mehrere Generatoren.

**Freistellen** (Auswahl-Leiste unter einem einzelnen Bild, Schere):
- „Einfarbigen Hintergrund entfernen“ – lokal und sofort: Flutfüllung vom Rand mit weichen
  Kanten (Farbe wird an den Kanten entmischt, keine hellen Säume). Ersetzt das Bild durch
  `<name>-freigestellt.png` (ein Rückgängig-Schritt, das Original bleibt in `assets/`). Klappt nur
  bei einfarbigem Hintergrund, sonst kommt ein Hinweis.
- „Mit KI freistellen“ – neue Karte mit dem Bild als Referenz 1 und transparentem Hintergrund,
  startet sofort (GPT Image über dein ChatGPT-Abo, ~1 Min.). Für Fotos und unruhige Hintergründe.

## Agent-Karte

„Generieren“ → **Agent-Karte** startet ein Gespräch auf dem Canvas. Über „Erst besprechen“ an
einer Generator-Karte oder den Ergebnis-Ausgang → „Besprechen“ wird die Quelle gleich
verbunden. Im Kartenkopf wählst du wie in T3 **Modell** (Claude Opus/Sonnet/Fable/Haiku oder über
Codex GPT-6.2 Sol, GPT-6.2 Astra, GPT-6.1 Terra, GPT-6 Luna) und **Denkaufwand** (Niedrig bis Max).
Neue Karten übernehmen die letzte Wahl. Die erste Nachricht startet einen T3-Thread
im Projekt Slate. Danach zeigt der Kartenkopf das Modell und den Status des Threads.
Mit **+** beginnst du ein neues Gespräch, über **↗** öffnest du den Verlauf in T3.

Verbundene Karten liefern Prompt, Bilder und Ergebnisse als Dateipfade, Einstellungen, Preset,
Palette und Notizen. Bei unveränderten Quellen folgt nur ein kurzer Hinweis. Der Agent kann
Referenzen besprechen, nach deinem OK generieren, Entwürfe als HTML/SVG platzieren und Texte
als Notizen oder direkt auf dem Board festhalten. Vorschläge füllen das Eingabefeld.
Die Karte lässt sich skalieren. Das Mausrad scrollt den Verlauf. Zum Markieren von Text zuerst
die Karte auswählen. Über MCP legt `add_node type:"agent"` eine Karte an, `node` liefert
`thread` und `connected`.

## Bereiche

Ein Board in Arbeitsfelder gliedern – etwa „Name“, „Logo“, „Website“: Datei-Pill → **Bereiche**.
Ein Bereich ist ein großer Rahmen (gestrichelt, Name groß darüber), als `meta.area` markiert. Was man
darin anlegt – zeichnen, einfügen, Karten, Agent-Ergebnisse –, wird automatisch sein Kind und zieht
mit. Im Panel: **Neuer Bereich** (rechts neben den anderen), **Aus Auswahl** (legt einen Bereich um
die Auswahl), **Rahmen als Bereich**, **Alles** (ganzes Board). Klick auf einen Bereich springt hin,
Doppelklick benennt um; pro Zeile: Notizblock des Bereichs, Umbenennen, Auflösen (Inhalt bleibt).
Agent-Karten nennen ihren Bereich im Kontext. Agents: MCP `area`, CLI `area …`; zum Anlegen in einem
Bereich `frame: "<Name>"`.

## Notizblock

Notizen sammeln, ohne den Canvas vollzuschreiben: Datei-Pill → **Notizen** (Symbol Notizblock).
Ein Haupt-Notizblock plus beliebig viele weitere pro Board (z. B. einer je Bereich; Wahl oben im
Panel: wechseln, umbenennen, neu, löschen). Generieren → Notizblock legt im Bereich einen eigenen
Block an (Name = Bereich), sonst einen weiteren. Das Panel zeigt den Block des Bereichs, in dem
man gerade ist, bzw. der ausgewählten Karte; im Kartenkopf lässt sich der Block wechseln.
Gespeichert im Board (zieht beim Umbenennen/Duplizieren/Löschen mit),
geschrieben in tldraws Handschrift (Shantell Sans). Die letzte Zeile „Neue Notiz …“ wird beim
Tippen zur Notiz; geleerte Notizen verschwinden.

- **Bilder anhängen**: eine Auswahl vom Canvas auf eine Notiz (oder in den freien Bereich = neue
  Notiz) **ziehen** – die Ebenen bleiben, wo sie waren; Bilder und Generator-Ergebnisse hängen
  sich direkt an, Zeichnungen/Texte/gemischte Auswahl als PNG. Außerdem: Büroklammer
  („Auswahl anhängen“), Bild einfügen (⌘V), Dateien oder Bilder aus dem „Bilder“-Panel hineinziehen.
  Bilder einer Notiz lassen sich auf den Canvas oder auf eine Generator-Karte ziehen.
- **In Generierung übernehmen** (✦ an der Notiz): Text als Prompt, Bilder als Referenzen – in die
  ausgewählte Generator-Karte (Text wird angehängt) oder eine neue rechts neben dem Notizblock.
- **Karte auf dem Canvas**: „Auf den Canvas“ bzw. Generieren → Notizblock. Dieselben Notizen,
  frei skalierbar, mit zwei Ausgängen: **Notizen** (alle Texte → Prompt) und **Bilder** (→ Referenzen).
  Auch auf die Karte lässt sich eine Auswahl ziehen.
- **Mit Claude** / „Mit Claude besprechen“: eine Claude-Karte, verbunden mit dem Notizblock. Sie
  bekommt alle Notizen (Text + Bildpfade) als Kontext und hält neue Ideen als eigene Notizen fest
  (markiert „Claude“).
- Agents: MCP `notes` (list/add/attach/update/remove/card/generate, Blöcke mit `pad`), CLI `notes …`.

## Chat mit T3

Datei-Pill → Sprechblase (oder Tab „Chat“) führt einen Chat aus **T3 Code** in Slate weiter: oben
den Thread wählen (Slate und benachbarte Projekte, neueste zuerst). Die Liste zeigt den Modellnamen
neben dem Titel. Unter „Neuer Chat“ wählst du Modell und Denkaufwand vor der ersten Nachricht. Nachrichten
gehen über die lokale `t3`-CLI an denselben Thread – der Agent arbeitet weiter in T3 (deine Abos,
kein API-Key), Slate zeigt den Verlauf (alle 2,5 s, solange er arbeitet). Läuft der Agent gerade,
wird die Nachricht als nächster Schritt zugestellt. „Kontext“ schickt Board-Link und ausgewählte
Ebenen mit IDs und, wenn möglich, ein PNG der Auswahl (längste Seite max. 1600 px). Slate legt das
PNG in `assets/<board>/` ab und sendet seinen lokalen Dateipfad mit. Neue Threads heißen nach
deiner Nachricht (T3 verfeinert den Titel). Freigaben/Rückfragen des Agents
beantwortest du in T3 (Hinweis im Panel). Andere Projekte: `SLATE_CHAT_PROJECTS=/pfad/a,/pfad/b`;
CLI-Pfad: `SLATE_T3_CLI` (Standard `~/.t3/bin/t3`).
Die Chat-API nimmt nur Anfragen aus Slate selbst an (Header `x-slate-chat: 1` + Origin-Prüfung),
damit keine fremde Webseite deinem Agenten Nachrichten unterschieben kann.

## Bilder: Zwischenablage und Pinterest

Datei-Pill → Bilder-Symbol (oder Tab „Bilder“) zeigt zwei Übersichten:
- **Zwischenablage**: Solange der Slate-Server läuft, beobachtet er die macOS-Zwischenablage und
  merkt sich jedes kopierte **Bild** – „Bild kopieren“ im Browser, Screenshot mit ⌘⇧⌃4, eine
  Bilddatei im Finder. Text wird nie gelesen; Inhalte, die Apps als vertraulich markieren
  (Passwort-Manager), werden übersprungen. Die Bilder liegen nur lokal in `clipboard/`
  (gitignored), 7 Tage bzw. höchstens 80 Stück; dasselbe Bild erscheint nur einmal (rückt nach
  oben). Pause-Knopf, × je Bild, „Leeren“. macOS fragt beim ersten Mal evtl., ob `osascript` die
  Zwischenablage lesen darf.
- **Pinterest**: alle Pins der verbundenen Boards, neueste zuerst, Filter je Board. „Boards“ öffnet
  die Verwaltung (siehe unten), ↻ aktualisiert alle Boards.

Bilder anklicken wählt sie aus (mehrere möglich, mit Nummer). Dann: **Platzieren** (auf den
Canvas), **Generieren** (neue Generator-Karte mit den Bildern als Referenzen, Prompt im Fokus),
**Besprechen** (dieselbe Karte + Claude-Karte daneben), **Zur Karte** (als
Referenzen der ausgewählten Generator-Karte). Bilder lassen sich auch auf den Canvas ziehen – auf
eine Generator-Karte gezogen werden sie Referenzen; Doppelklick platziert. Bilder aus der
Zwischenablage werden dabei nach `assets/<board>/` kopiert.

## Marken-Kit

Datei-Pill → Paletten-Symbol öffnet das Panel. Pro Board wählbar (Standard: Kit `brand`).
- **Farben**: jede Palette als Farbstreifen; die erste ist die **Hauptpalette** („Haupt“, größer).
  Farbe anklicken wendet sie auf die Auswahl an (sonst Hex kopieren), ziehen setzt sie auf einer
  Ebene (rückgängig mit ⌘Z). Stift-Symbol: Farben benennen/ändern, umbenennen, „Als Hauptpalette“,
  löschen. Raster-Symbol: als Farbtafel auf den Canvas. Bild auswählen → „Farben“ extrahiert eine
  Palette (mit Vorschaubild des Quellbilds, `source` im Kit) und hebt sie kurz hervor. Im
  Design-Inspektor wechselt „Passende Farben“ zwischen Abstufungen, Neutralen und Akzenten sowie
  bis zu vier Kit-Paletten. Eingeklappte Bereiche merkt sich der Browser.
- **Presets**: Stilbeschreibung + Palette + Format/Ausgabe für Generierungen.
- **Typografie**: Rollen (Display, Headline, Body, Label) in Geist / Geist Serif / Geist Mono.
- **Logos & Referenzen**: Bild auswählen → „Ins Marken-Kit“ / „Als Logo“.
- Design-Tokens: Kopier-Symbol im Kopf oder `/api/brands/<kit>/tokens.css`.

## Pinterest

Bilder → Pinterest → **Boards**. Dort:
- **Verbunden**: jedes Board mit Titelbild, Pin-Zahl, letztem Abgleich (und dem Slate-Board, falls
  es ein anderes ist). ↻ aktualisiert, „…“ zeigt Rahmen zeigen · Pausieren/Fortsetzen · Link ändern ·
  Entfernen (optional samt Rahmen auf diesem Board). Ist ein Board bei Pinterest nicht mehr
  erreichbar, steht das rot dabei – „Neuen Link eintragen“ oder „Entfernen“ –, und im Pins-Raster
  erscheint ein Hinweis „Beheben“.
- **Board per Link verbinden**: Link eines **öffentlichen** Boards einfügen → „Verbinden“.
- **Weitere Boards von …**: die öffentlichen Boards des Pinterest-Kontos (aus dessen neuesten Pins),
  ein Klick verbindet. Ohne verbundenes Board fragt Slate nach dem Pinterest-Namen.

Alle Pins eines Boards (bis zu den 50 neuesten) landen in einem eigenen Rahmen („Pinterest ·
<Board>“), danach kommen neue Pins automatisch dazu (Abgleich alle 15 Min., solange Slate läuft).
Ist das Slate-Board gerade nicht offen, warten die Bilder und werden beim Öffnen platziert. Slate
merkt sich die Pinterest-ID jedes Boards: **umbenannte Boards** werden automatisch unter der neuen
Adresse wiedergefunden. **Bei Pinterest gelöschte Pins** verschwinden aus „Bilder“ (die Kopie auf
dem Canvas bleibt) – erkennbar nur, solange ein Board höchstens 50 Pins hat. Quellen sind das
öffentliche Board-Widget (bis 50 Pins) und der RSS-Feed (~25 Pins) als Rückfall; dasselbe Bild wird
nur einmal platziert. Geheime Boards und Board-Bereiche haben keinen Feed. Bilder nur für die
eigene Arbeit nutzen – Rechte bleiben bei den Urhebern.

## Agents: Generieren, Marken-Kit, Pinterest per CLI

```sh
# Einmal-Befehl: Karte anlegen, Referenzen verbinden, generieren, Ergebnis platzieren
npm run slate -- generate "Heraldischer Adler, flach" --mode svg --preset wappen --ref ./skizze.png --place
# Schritt für Schritt
npm run slate -- add node generate --prompt "Wortmarke Nordwerk" --preset wappen
npm run slate -- connect <bildId|textId> <kartenId>   # Bild → Referenz, Text → Prompt
npm run slate -- ref <kartenId> ./moodboard.jpg       # Datei als Referenz anlegen
npm run slate -- node <kartenId>                      # Einstellungen, Referenzen, Ergebnisse
npm run slate -- node set <kartenId> --palette kern --aspect landscape --n 2
npm run slate -- node set <kartenId> --transparent on     # nur das Motiv (off = mit Hintergrund)
npm run slate -- node set <kartenId> --briefing off       # „Briefing läuft“ beenden, ohne zu generieren
npm run slate -- run <kartenId> --place                   # Hinweise (z. B. nicht transparent) auf stderr
npm run slate -- run <kartenId> --chain                  # startet alle Vorgänger zuerst neu
npm run slate -- runs                                     # laufende Generierungen im Tab
# Freistellen
npm run slate -- cutout <bildId> [--tolerance 12] [--holes]   # einfarbigen Hintergrund lokal entfernen
npm run slate -- cutout <bildId> --ai --place                 # mit GPT Image freistellen
# Ketten: Ergebnis 2 weiterentwickeln (neue Karte rechts daneben, Bild 2 als Referenz 1)
npm run slate -- chain <kartenId> --image 2 --prompt "Als Wappen auf dunklem Grund" --run
npm run slate -- chain <kartenId> --image 1 --mode refine --prompt "goldener, weniger Details"
npm run slate -- chain <kartenId> --mode variants --place
npm run slate -- connect <kartenId> <andereKarte> --image 3   # nur Ergebnis 3 als Referenz
npm run slate -- place <kartenId> --index 2
# Marken-Kit (brands/<kit>.json, Standard: Kit des Boards)
npm run slate -- brand show
npm run slate -- brand palette add "Kern" "#0F172A:Tinte" "#C9A227:Gold" "#F5F1E8:Papier"
npm run slate -- brand preset add "Wappen" --prompt "flat heraldic crest" --palette kern --mode svg
npm run slate -- brand preset add "Logo frei" --prompt "flat logo mark" --transparent
npm run slate -- brand asset add ./logo.svg --role logo
npm run slate -- brand palette place kern
npm run slate -- brand tokens > tokens.css
# Pinterest
npm run slate -- inspiration add https://www.pinterest.com/<name>/<board>/
npm run slate -- inspiration list --all                   # alle Quellen (sonst nur die dieses Boards)
npm run slate -- inspiration boards [pinterest-name]      # weitere Boards des Kontos, connected = verbunden
npm run slate -- inspiration sync [id]
npm run slate -- inspiration pause|resume <id>
npm run slate -- inspiration relink <id> <neuer-board-link>  # Rahmen und Pins bleiben
npm run slate -- inspiration rm <id>
npm run slate -- inspiration images --limit 10            # Pins mit lokalen Dateipfaden
# Zwischenablage (kopierte Bilder; n = 1 ist das neueste)
npm run slate -- clipboard                                # n, id, Datei, Größe
npm run slate -- clipboard place 1 2 --w 400
npm run slate -- ref <kartenId> clip:1                    # kopiertes Bild als Referenz (auch generate --ref clip:1)
npm run slate -- clipboard rm 3 · clipboard clear · clipboard pause|resume
```

Ein gewähltes Preset übernimmt wie in der Karte seine Palette, sein Format und seine Ausgabe,
sofern nicht ausdrücklich angegeben (`--palette none` = freie Farben). Alte Pipeline-Knoten
(`combine`, `load-image`, `preview`) in bestehenden Boards funktionieren weiter.

## Lizenzen & Credits

- [tldraw SDK](https://tldraw.dev) – eigene Lizenz; lokale Entwicklung ohne Lizenzschlüssel, Badge bleibt sichtbar.
- `vendor/extract-taste/` – unveränderte Kopie von [extract-taste](https://github.com/ibelick/skills/tree/main/skills/extract-taste) (ibelick, MIT).
- `vendor/taste-guidelines/` – Seitenrahmen nach „Basic Brand Guidelines“ von Reserve, Carlo Santi und Lauren Palma, CC BY 4.0.
- Schriften: [Geist](https://vercel.com/font) (SIL OFL).
