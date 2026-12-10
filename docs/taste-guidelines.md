# Taste-Extraktion 2 · Marken-DNA → Brand Guidelines

Stand 2026-12-08 · gebaut (siehe „Umsetzung – Stand“ unten).

## Ziel

Aus Marken-Referenzen (Case Studies, Poster, Pins, PDFs) wird die **Marken-DNA** gelesen und auf
**unsere Marke** übertragen. Ergebnis ist immer dieselbe **Guidelines-Karte**: eine große Karte auf dem
Canvas mit Seiten im festen Raster (Vorbild: „Shortlist – Brand Guidelines“, Rahmen nach „Basic Brand
Guidelines“ von Reserve, CC BY 4.0, mit Namensnennung im Fuß).

Von der Referenz übernehmen wir die **Bauweise**, nie den Inhalt:

| Referenz | Übertragung auf uns |
| --- | --- |
| DARC: bewegungsunscharfes Foto (Reiter), große Serifen-Wortmarke, kleines gestochenes Emblem, Versal-Captions links/rechts, Akzent unten | gleiche Bildsprache mit **unserem Motiv** (z. B. Falke), unsere Wortmarke, unser Emblem, unsere Captions |
| MAD: dunkles Tier-Foto, zwei Ovale – Serifen-Monogramm gestapelt + gestochenes Tier | dunkles Falken-Foto, Oval mit **AB**-Monogramm + gestochener Falke |

Was an früheren Versuchen (Motiv unscharf, falsche Ovale) noch nicht optimal war und hier gelöst wird:
- Text, Monogramme und Embleme stecken im generierten Bild → ungenau, nicht editierbar.
  **Neu:** Bilder werden ohne Text/Zeichen generiert; Wortmarke, Monogramm und Emblem sind SVG und
  liegen als eigene Ebene darüber (HTML-Seite).
- Das Motiv wird nur ausgetauscht, die Komposition der Referenz (Lockup-Position, Captions, Rahmen)
  fehlt. **Neu:** Die DNA hält die Komposition fest, das Stimmungsbild baut sie nach.
- Inhalt passt nicht genau (falsche Initialen, falsches Tier). **Neu:** feste Inhaltsquelle (unten).

## Begriffe

- **Referenz** – Bilder auf dem Board, URLs, Pinterest-Pins, PDFs. „Ganze Referenz“ = alle Bilder eines
  Projekts zusammen lesen, nicht ein einzelnes.
- **DNA** – die übertragbaren Eigenschaften: Haltung, Bildsprache, Zeichen-Bauweise, Typografie, Farbe,
  Komposition, grafische Elemente, Regeln, Vermeiden.
- **Motiv** – was der Nutzer für uns vorgibt, z. B. „Falke als Wappentier“. Optional; ohne Motiv schlägt
  der Agent eins vor.
- **Inhalt** – Name, Initialen, Angebot, Zielgruppe, Claims. Quelle: der Notizblock **„Marke · Inhalt“**
  des Boards (MCP `notes` mit `pad`; fehlt er, legt `taste new` ihn mit einer Vorlage an, die der Nutzer
  füllt), ergänzend die Beschreibung im Marken-Kit. Was dort noch fehlt, wird ein Platzhalter im Ton des
  Nutzers und in `taste.json` als `placeholder` markiert; die Karte zeigt solche Stellen dezent an.
- **Zweck** – `marke` (immer) oder `website` (fügt UI-Seiten hinzu). Später: `praesentation`, `social`.

## Ablauf

1. **Auftrag** (UI „Taste“ an Bildern/Pins oder MCP/CLI): Referenzen, Zweck, Motiv, „ganze Referenz“
   ja/nein, Bilder generieren ja/nein (Standard ja, je Lauf wenige Minuten im ChatGPT-Abo).
2. **Ansehen und zerlegen** – jedes Bild selbst ansehen (bei Case-Study-Seiten die Bilder, nicht das CSS
   der Plattform). Ergebnis `dna` in `taste.json`, jede Aussage mit Beleg (welches Referenzbild).
3. **Übertragen** – Zuordnung Referenz → wir als Tabelle (Tier, Name/Monogramm, Branche, Ort, Claims).
   Steht auf der Seite „Übertragung“, damit nachvollziehbar ist, was übernommen und was ersetzt wurde.
4. **Zeichen entwerfen** – immer neu, passend zur DNA: Wortmarke, Monogramm, Bildzeichen (Motiv) und
   Lockups (quer, gestapelt, Siegel/Oval). SVG über eine Generieren-Karte im SVG-Modus (Claude Opus 5.5,
   Mittel), 2–3 Varianten, Gedächtnis an für Nachbesserung. Der Agent wählt die stärkste und nennt sie.
5. **Bildwelt**
   - **Pinterest:** 6–8 Pins aus der Bibliothek, die zur DNA passen (`inspiration images`, ansehen,
     auswählen, Begründung je Pin in einer Zeile).
   - **Generiert:** 2–4 Key Visuals über Generieren-Karten (PNG): Prompt = Bildsprache der DNA + Motiv,
     Referenzen = 1–3 Bilder der Referenz (Stil) + 1–2 Pins; **kein Text, keine Logos im Bild**;
     Platz für den Lockup gemäß Komposition freilassen.
   - Die Karten liegen in einem Bereich „Werkstatt · <Titel>“ neben der Guidelines-Karte.
6. **Guidelines-Karte bauen** – der Agent füllt `taste.json` und legt SVGs/Bilder ab; die feste Vorlage
   zeichnet alle Seiten.
7. **Prüfen und übernehmen** – `taste check` (Schema, Pflichtseiten, Dateien, Kontrast), `shot` je Seite
   neben die Referenz legen, nachbessern. Auf OK: `taste kit` übernimmt Palette mit Rollen, Typo-Rollen,
   Zeichen als Logos, Bildsprache als Generieren-Preset „Bildwelt · <Titel>“.

## Guidelines-Karte

- Ein Rahmen „Guidelines · <Titel>“, darin Seiten **1600 × 900** (16:9), 4 pro Reihe, 80 px Abstand,
  feste Reihenfolge. Jede Seite ist eine eigene HTML-Ebene (einzeln ansehbar, exportierbar, später PDF).
- **Seitenrahmen** (wie Shortlist): Bildfläche oben ≈ 72 %; unten ein Band aus Titel + Kurztext (≈ 40 %),
  drei Stichpunkte (≈ 20 %), Fließtext (≈ 40 %); Fußzeile „<Name> · Brand Guidelines | Kapitel |
  Seitenzahl“; rechte Leiste mit Zeichen und Jahr. Feine Linien als Raster. Farben, Schrift und Linien der
  Seiten kommen aus der Taste – die Guidelines sind selbst im neuen Stil gesetzt.

### Seiten · Zweck Marke

| Nr. | Seite | Inhalt |
| --- | --- | --- |
| 01 | Cover | Wortmarke groß, „Brand Guidelines“, Jahr |
| 02 | Haltung | drei Eigenschaften, ein Absatz Haltung (unser Inhalt) |
| 03 | Übertragung | Referenz-Thumbnails, DNA in Stichworten, Tabelle Referenz → wir |
| 04 | Stimmungsbild | Key Visual vollflächig + Lockup und Captions in der Komposition der Referenz |
| 05 | Zeichen | Wortmarke, Monogramm, Bildzeichen, Lockups |
| 06 | Logo-Größen | Lockup in 5 Größen, Mindestgröße, Schutzraum |
| 07 | Farbversionen | hell, dunkel, Markenfarbe, auf Foto |
| 08 | Kernpalette | Felder mit Name, HEX, RGB, CMYK, Token, Rolle |
| 09 | Farbanteile | Streifen nach Anteil + Regel |
| 10 | Schrift | Familien, Schnitte, wofür |
| 11 | Typo-Skala | Rolle · Schnitt · px · rem, echte Sätze |
| 12 | Bildwelt · Regeln | 4–6 Regeln (Licht, Bewegung, Ausschnitt, Farbe, Korn) + Pinterest-Auswahl |
| 13 | Bildwelt · Key Visuals | die generierten Bilder |
| 14 | Grafische Elemente | Rahmen/Ovale, Linien, Muster, Siegel |
| 15 | Anwendungen I | Visitenkarte, Briefkopf |
| 16 | Anwendungen II | LinkedIn-Post, Titelfolie |
| A | Referenz | die Referenzbilder, nur zum Vergleich (lokal, nicht teilen) |

### Zusätzlich · Zweck Website

| Nr. | Seite | Inhalt |
| --- | --- | --- |
| 17 | Primitives | Abstand, Radius, Strich, Tiefe, Raster, Bewegung |
| 18 | Buttons | Primär, Sekundär, Text × Ruhe, Hover, Gedrückt, Fokus, Aus |
| 19 | Komponenten | Navigation, Eingabe, Badge, Karte, Listenzeile – aus den Werten gebaut |
| 20 | Website-Hero | die eigene Website, erster Bildschirm |
| 21 | Sektion | eine Inhaltssektion (Angebot oder Ablauf) |

## Daten · `assets/<board>/taste/<slug>/taste.json`

```jsonc
{
  "version": 2, "title": "Gestochen und bewegt", "purpose": ["marke"], "motif": "Falke als Wappentier",
  "references": [{ "src": "/assets/…", "note": "DARC Poster" }],
  "dna": {
    "attitude": { "traits": ["ruhig", "souverän", "präzise"], "text": "…" },
    "imagery": { "rules": ["Bewegungsunschärfe am Motiv, Kopf scharf", "…"], "light": "…", "grade": "…" },
    "mark": { "construction": "Ovalrahmen 1 px, gestochene Tierfigur, Serifen-Monogramm gestapelt", "rules": [] },
    "type": [{ "role": "display", "family": "serif", "geist": "Geist Serif", "weight": 400, "size": 96, "line": 1.0, "tracking": -0.02 }],
    "colors": [{ "name": "Rauch", "hex": "#1A1714", "role": "ground", "share": 0.55 }],
    "composition": ["Lockup zentriert auf vollflächigem Foto", "Captions in Versalien links und rechts"],
    "elements": ["Oval 1 px", "feine Linien"], "rules": ["…"], "avoid": "…",
    "evidence": { "imagery.rules.0": ["ref-1", "ref-3"] }
  },
  "transfer": [{ "from": "Pferd", "to": "Falke" }, { "from": "MAD", "to": "AB" }],
  "content": { "name": "Ada Brandt", "initials": "AB", "offer": "KI-Beratung", "claims": ["…"], "placeholder": true },
  "marks": { "wordmark": "marks/wordmark.svg", "monogram": "marks/monogram.svg", "symbol": "marks/symbol.svg", "lockups": {} },
  "imagery": { "pins": [{ "src": "…", "why": "…" }], "generated": [{ "src": "…", "card": "shape:…", "prompt": "…" }] },
  "primitives": { "unit": 8, "radius": { "control": 0, "card": 0, "pill": 999 }, "stroke": [1, 1.5], "grid": { "columns": 12 }, "motion": { "ease": "…", "ms": 200 } },
  "components": { "button": { "…": "…" } },
  "pages": { "15": { "html": "pages/15.html" } }
}
```

Freie HTML-Teile (eigene Seite 04, 14, 15, 16, 20, 21) dürfen als Datei in `pages/` überschrieben werden;
alle anderen Seiten zeichnet die Vorlage nur aus den Daten.

## Umsetzung (Bauplan)

- `shared/tasteGuide.ts` – Typen, Validierung, Seitenliste je Zweck.
- `vendor/taste-guidelines/` – Vorlage: Seitenrahmen + eine Render-Funktion je Seitentyp
  (Cover, Text, Übertragung, Stimmungsbild, Zeichen, Logo-Größen, Farbversionen, Palette, Anteile,
  Schrift, Typo-Skala, Bildwelt, Elemente, Anwendung, Primitives, Buttons, Komponenten). Aufruf
  `index.html?page=<nr>` für eine Seite.
- `server/tasteFiles.ts` – `taste new --zweck --motiv` legt `taste.json` + Ordner an; `check` prüft Schema,
  Pflichtseiten, Dateien, Kontrast (Text auf Grund ≥ 4,5:1), fehlende Platzhalter-Markierung.
- `src/taste/place.ts` – Version 2: feste Seiten im Raster statt gepackter Pieces; verschobene Seiten
  bleiben, wo der Nutzer sie hingelegt hat.
- Generieren: Hilfsbefehl `taste work <slug>` legt die Werkstatt (Bereich + Karten für Zeichen und Key
  Visuals mit Prompts/Referenzen) an; die Karten bleiben normale Generieren-Karten (Gedächtnis, Verlauf).
- `taste kit` – zusätzlich Typo-Rollen, Zeichen als Logos, Preset „Bildwelt · <Titel>“.
- Skill `skills/slate-taste` neu für diesen Ablauf; alte Taste-Canvases (Version 1) bleiben lesbar.
- MCP/CLI: `taste new|work|check|place|kit|read` mit `zweck`, `motiv`.

## Entscheidungen

- **Schriften:** nur Geist, Geist Serif und Geist Mono (`/fonts/geist.css`). Lebt eine Referenz von einer
  anderen Schrift, wird sie der passenden Geist-Familie zugeordnet (`type[].geist`) und der Charakter über
  Schnitt, Größe, Laufweite und Versalien nachgebildet. Keine Google Fonts.
- **Seitenformat:** 16:9, 1600 × 900.
- **Inhalte:** Notizblock „Marke · Inhalt“ (siehe Begriffe).

## Umsetzung – Stand

- Gebaut wie oben, mit diesen Präzisierungen: Inhalte im Notizblock als Zeilen „Feld: Wert“ (Vorlage
  `CONTENT_TEMPLATE`); Platzhalter als `{{…}}` in jedem Text oder `content.placeholder` (Liste von Feldern
  bzw. `true`). Seitentexte je Seite in `pages.<nr>.title|bullets|text`. Zeichen- und Bildpfade: Datei im
  Taste-Ordner (`marks/…`, Bilder flach) oder `/assets/<board>/<datei>`. Lockups optional – ohne SVG setzt
  die Vorlage Bildzeichen + Wortmarke zusammen. `mood.layout`: `center` (DARC), `seal` (MAD), `corner`.
- Die gebaute `index.html` ist eigenständig (CSS, Skript, Daten, SVGs eingebettet) und darf per CSP nur
  von Slate laden. Eigenes Seiten-HTML läuft ohne Skripte/Event-Handler in einem Shadow Root der Bildfläche.
- `taste check` meldet zusätzlich `complete` (keine Seite wartet auf Inhalt, keine Platzhalter), Text-Überlauf
  je Seite, zu weite viewBoxen und `<text>` in Zeichen (als Bild-Logo ohne Geist).
- Offen: PDF-Export der Seiten; Zeichen mit `<text>` müssten für das Marken-Kit in Pfade umgewandelt werden
  (kein Font-Werkzeug im Projekt); Zweck `praesentation`/`social`.
