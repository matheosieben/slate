# Slate Taste 2 – Guidelines-Vorlage

Feste Vorlage der Guidelines-Karte (Spec: `docs/taste-guidelines.md`). Slate baut daraus bei jedem
`taste check` / `taste place` die `index.html` eines Taste-Ordners (`assets/<board>/taste/<slug>/`):
`guide.css`, `guide.js` und die Daten aus `taste.json` (Zeichen-SVGs aus `marks/` und eigene
Seiten-HTML aus `pages/` eingebettet) landen in einer einzigen Datei. `index.html?page=05` zeigt eine
Seite in 1600 × 900, `index.html` alle untereinander.

- `index.html` – Gerüst mit den Platzhaltern für CSS, Daten und Skript.
- `guide.js` – Seitenrahmen und eine Render-Funktion je Seitentyp (`R.cover`, `R.marks` …).
- `guide.css` – Rahmen und Bausteine; Farben und Schrift kommen als Custom Properties aus der Taste.
- `example/` – Beispiel-`taste.json` (DARC + MAD → Falke) mit Zeichen als SVG und Dummy-Bildern.

Seiten-Texte: jede Seite nimmt `pages.<nr>.title|bullets|text` aus `taste.json`, sonst einen Text aus
den Daten. `{{…}}` in einem Text markiert einen Platzhalter (gepunktet unterstrichen).

## Namensnennung

Der Seitenrahmen (Bildfläche oben, Band aus Titel / drei Punkten / Fließtext, Fußzeile, rechte
Leiste) ist angelehnt an **„Basic Brand Guidelines“ von Reserve, Carlo Santi und Lauren Palma**,
lizenziert unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Geändert: Format
1600 × 900, deutsche Beschriftung, Farben und Schrift aus der jeweiligen Taste, eigene Seitentypen.
Jede Seite nennt die Quelle im Fuß.
