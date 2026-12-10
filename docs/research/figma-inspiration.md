# Figma UI3 and image workflows for Slate

Research date: December 5, 2026. Scope: public documentation, published interface images, and a read-only review of the Slate checkout. “(unverified)” marks a detail that could not be established for the current editor or product. Proposed Slate values are design targets.

## Executive summary

- Figma docked its resizable sidebars after the UI3 beta. The bottom toolbar still floats. Minimize UI is a distinct, reversible workspace state. Slate’s permanent floating sidecards reflect the early UI3 direction.
- Slate already has the right basic dark palette, toolbar location, property sections, numeric scrubbing, and selection badge. The high-impact visual changes are flatter sidebars, quieter hierarchy, smaller controls, and a coherent Slate icon family.
- Use the published asset images to compare geometry and states. Treat Figma’s official plugin color tokens as a useful numerical reference and the published screenshots as evidence for individual editor states.
- Weave supplies the strongest graph interaction pattern: a wire can land on the whole target card, compatible empty-canvas drops open a node picker, and reference inputs appear as they are used.
- Figma Design supplies the strongest graph-free entry point: select a canvas image or add reference thumbnails and type the prompt in the same surface.
- Put a prompt, ordered reference thumbnails, a Run button and result previews on Slate’s Generate node. Keep standalone Prompt, Combine and Preview nodes available for reuse and branching.
- Use a compact Brand Kit for named swatches, Geist text presets, crest assets, reference roles and prompt fragments. Save a snapshot with each run so later edits to the kit preserve generation history.
- Keep the existing ChatGPT subscription-backed generation path and expose the same actions through Slate’s bridge. Ship the shortest useful path first: select an eagle reference, open a generator, type a prompt, run, choose a result.

## A. Figma UI3 look and interaction

### Visual tokens

Plugin tokens are official values for themed plugin UI. Screenshot values below are raw RGB pixel samples from individual published images. The dark source shows an actual page background field set to `#1E1E1E`. Its File/Assets tabs represent an earlier left-navigation variant of UI3. The light properties image is a composed Help Center illustration. [Figma CSS variables][figma-tokens] · [Dark editor source][dark-editor] · [Right sidebar documentation][figma-right]

| Role | Dark reference | Light reference | Pilot in Slate |
| --- | --- | --- | --- |
| Canvas or page background | `#1E1E1E`, shown explicitly in the dark page field | Around `#F5F5F5` (unverified as the default in every editor/file) | Keep both existing canvas colors. |
| Panel surface | `#2C2C2C` in the dark capture | `#FFFFFF`, official plugin surface and published properties panel | Keep these surfaces and change their geometry. |
| Divider or dock seam | `#424242` at the sampled dock seam. Section-rule mapping (unverified). | `#E6E6E6`, official plugin border and published section rule | One 1 px seam at the canvas edge and one quiet section rule where needed. |
| Input background | `#383838` in the sampled dark page color control | `#F5F5F5`, official secondary background and published field | Use a neutral fill, transparent default border, and separate hover/focus state. |
| Neutral hover | Approximately `#383838`–`#444444` (unverified) | `#F5F5F5`, official plugin hover | Share one neutral hover between tools, rows and inputs where contrast permits. |
| Selected design layer | Deep blue around `#0D99FF33` over the panel (unverified) | `#E5F4FF`, official plugin selected. `#BDE3FF` stronger or selected-hover. `#F2F9FF` secondary. | Select with a soft inset row. Reserve solid blue for active tools or primary action. |
| Primary / secondary / tertiary ink | `#FFFFFF` or white at 90% / 70% / 40% are practical proxies (unverified exact editor opacities) | `#000000E5` / `#00000080` / `#0000004D`, official plugin ink | Use near-opaque values for text, lower opacity for metadata and decorative icons. For 11 px text, target at least 4.5:1 where it carries information. |
| Brand and active tool | `#3F8AE2` in the sampled dark Move tile. Universal dark active token (unverified). | `#0D99FF` in the published Move tile and official brand token. `#007BE5` hover/strong border in plugin UI. White on brand. | Share `#0D99FF` across selection and connectors only where it means active. Use a white glyph on an accessible blue treatment and check the icon contrast in both themes. |
| Focus and selection | `#0D99FF` reference as a visible ring, dark editor mapping (unverified) | `#0D99FF` selected border and `#007BE5` strong selected border in the plugin kit | Use a 1 px inset for field editing and a 2 px visible keyboard ring for buttons and rows. |
| Menus and tooltips | Around `#1E1E1E` with near-white text (unverified exact fill) | Dark menus and tooltips in both themes, per the UI3 kit implementation. Specialized pickers can have a themed surface. | Use a dark command menu style, a themed inspector picker and one elevation scale. |

Typography evidence is mixed. The third-party implementation based on the official UI3 kit uses Inter, 11/16 px, weight 450, and `0.005em` tracking, with 13 px and 15 px larger sizes. Figma’s Inter retrospective establishes historical use, and a third-party font inspection identifies Figma Sans and Figma Mono on the public-facing site. The current editor’s exact family, weight and tracking are **(unverified)**. Slate can use Geist at 11/16 px for fields and rows (400–450), 11/16 px at 500–550 for section labels, and 13/18 px at 550 for selection/file headers. Use tabular numbers in the same family. [Official UI3 kit][figma-kit-file] · [Kit walkthrough][figma-kit] · [Kit implementation metrics][kit-metrics] · [Figma on Inter][figma-inter] · [Public-site font inspection][font-inspect]

### Geometry and workspace

| Element | Published reference | Slate target |
| --- | --- | --- |
| Sidebars | Docked during full UI3 rollout, user-resizable. Exact default width is (unverified). Published crops are consistent with a roughly 240 px properties pane when the 24 px inputs are used as the scale. The later navigation rail adds a separate width cost. | Start with 232–240 px left, 240–252 px right, with constrained resize and persistence. Let the center viewport lay out between them. |
| Edges and elevation | No floating gap in the docked workspace. The inspector close-up uses a rounded presentation mask. The toolbar is visibly elevated. | Dock with 0 px external gap/radius and a 1 px seam. Float the toolbar and transient tools. Use one modest toolbar shadow, e.g. `0 1px 3px #0003, 0 4px 12px #0002`. |
| Inspector and layers density | Kit proxy has 24 px controls and 5 px control radius. Published panel proportions support 24 px fields, a roughly 48 px selection header and 16 px side padding (unverified live dimensions). Layers are visually about 24–28 px tall (unverified). | Use 24 px controls/rows, 12–16 px section insets and 6–8 px internal gaps. Set 5 px field and row radii. Use 32–40 px section/header targets where an entire row acts as a control. |
| Toolbar | The official illustration’s shell, active button and visible icon form a roughly 48:32:16 proportion (unverified CSS dimensions). Ends are generously rounded with a low shadow. | 46–48 px high, 6–8 px padding, 32 px tools, 16 px glyphs, 12–16 px split triggers, 12–14 px shell radius, about 10–12 px off the lower edge. |
| Menus and tooltip | Kit proxy uses 13 px menus/dialogs, 5 px rows, 20/24/32 px control sizes. Actual editor menu spacing and motion (unverified). | 12–13 px menu radius and 4 px insets, 26–28 px items. Use a small high-contrast tooltip with its shortcut. |

The full UI3 rollout restored docked layers and properties panels after beta feedback about workspace and rulers. Minimize UI collapses both sides and keeps creation tools available. Selecting an object can bring back the right panel until deselection. Hide UI removes the toolbar too. The current Figma help shows a separate File/Agents/Assets/Tools/Variables rail. A full rail would use space for sections Slate does not need yet. Put File and Brand Kit in a small left switcher when there are two useful destinations. [UI3 decisions][figma-decisions] · [Rollout guide][figma-rollout] · [Navigation and layers][figma-left] · [Minimize and hide][figma-minimize] · [Editor teardown][editor-teardown]

**Slate delta.** The current CSS declares 250 px layers and 252 px inspector widths, 8 px outer offsets, 12 px shared card radii and two-layer elevation. The layers tree has 28 px rows and 13 px indentation per depth. Fields are 27 px high, and the 32 px toolbar buttons currently render 18 px glyphs. Geometry is already close for controls. Give docked panes and transient surfaces distinct styles and move the inspector’s existing zoom controls into its header area. [Slate surface CSS](../../src/ui/slate.css) · [Slate toolbar](../../src/ui/Toolbar.tsx) · [Slate inspector](../../src/ui/DesignPanel.tsx)

### Bottom toolbar and icons

- Figma’s documented sequence is Move (Move, Hand, Scale), Region (Frame, Section, Slice), Shape (rectangle default, line, arrow, ellipse, polygon, star, place image/video), Creation (pen/pencil), Text, Comment, Actions, and a mode switcher. The shown current light toolbar groups Draw, Design and Dev at the far right. The Actions sparkle sits just before the divider. Older captures show a four-dot Actions glyph. Dev Mode is a file mode and has a shortcut, `Shift+D`. [Tools and toolbar][figma-toolbar] · [Actions][figma-actions] · [Light toolbar image](../../.screenshots/research/figma-ui3-toolbar.png)
- The primary glyph selects the tool. A small adjacent chevron opens the group upward while preserving toolbar placement. Primary and menu trigger should have distinct names and keyboard targets. Slate already remembers the last tool per group. Use a single searchable `Aktionen` or `Bild erstellen` entry for the pipeline and keep specialist tools one menu deep. [Tools and toolbar][figma-toolbar] · [Slate toolbar](../../src/ui/Toolbar.tsx)
- The friendly visual quality comes from single-weight silhouettes, softened outside corners, open counterforms and coherent optical size between line-based and enclosed shapes. In the published toolbar the cursor is a rounded outlined arrow, region is a grid/hash, rectangle has small corner radii, pen is a softly shaped nib with one round counter, text is a restrained serif-like T, comment is a rounded bubble, and Actions is a rounded sparkle. The redesign also redrew roughly 200 icons. A 16 px visible glyph is a reasonable working estimate (unverified as an official toolbar SVG grid). The UI3 kit-derived plugin implementation describes Figma’s icons as 1 px stroke, which is secondary evidence and can vary by glyph. [Design rationale][figma-redesign] · [Kit implementation][kit-metrics] · [Toolbar image](../../.screenshots/research/figma-ui3-toolbar.png)
- Define a distinct Slate set with a 16×16 viewbox, 1.25 px optical stroke, round caps/joins, 1–2 px corner radii on closed shapes, consistent edge padding, and `currentColor`. Reserve fills for status dots, selection affordances or details that need a stronger signal. Inspect a first batch of cursor, frame, rectangle, pen, text, image, comment/note and actions at 1× and 2× and against both themes.

### Properties panel

The documented top has Design and Prototype tabs for editors, with zoom beside them. The selected frame reference shows a shape header, Position, Layout, Appearance and Fill. Figma’s documentation and teardown also show contextual component/instance controls, Auto layout, constraints, Typography, Stroke, Effects, Selection colors and Export. Auto layout can change the Layout controls and their labels depending on selection. A stable Slate order is selection heading → Position → Layout (including supported frame controls) → Appearance → Typography when applicable → Fill → Stroke → supported Effects → Export. Put page background, saved styles or variables, and page export in the no-selection view. [Figma right sidebar][figma-right] · [Layout decisions][figma-rollout] · [Editor teardown][editor-teardown] · [Property panel image](../../.screenshots/research/figma-ui3-properties.png)

- Position uses six align icons organized as two triplets, paired X/Y fields, rotation with an angle icon, and nearby flip/constraint actions. W/H sit under Layout with a compact aspect-lock button. Frame-only Clip content belongs below dimensions. Appearance places opacity and radius side by side, with a separate per-corner affordance where supported.
- Put small persistent prefixes inside the fields. Keep the existing horizontal prefix scrubbing with one undo step per drag, editable values with Enter/blur, Escape to revert, and arrow keys for fine steps. Apply Shift ×10 as a Slate convention. Use `Gemischt` for divergent multi-selection values, preserve zero as a distinct value and commit an explicit edit to all fields that support it. Figma’s exact scrub gain/modifier behavior and mixed-field rendering across property types are (unverified). [Figma geometry][figma-geometry] · [Slate fields](../../src/ui/Fields.tsx)
- Use a subdued heading with a trailing styles/variables affordance and `+` for list sections such as Fill, Stroke, Effects and Export. Keep single-row operations next to the affected property. Paint is a swatch, hex value and opacity. Anchor a themed color popover to the swatch with a saturation/value area, hue, alpha, Hex/RGB modes, an eyedropper where supported, and named Brand Kit colors. Delay gradient and image-fill controls until Slate can represent them. [Figma eyedropper][figma-eyedropper] · [Property panel image](../../.screenshots/research/figma-ui3-properties.png)

### Layers, menus and micro-interactions

- **Layers.** Figma places the file name and its dropdown above Pages and Layers. The File menu handles application commands and preferences, while the filename menu handles file actions. Current documentation shows collapsible page/layer sections, search/find, and a separate navigation rail. Layer icons distinguish frame/hash, component/instance diamond, group/dashed bounds, text, image and shape. Layer depth is communicated by indentation. The official docked example has a stronger blue selected row, a paler descendant range and purple component/instance glyphs. Slate can use 12–16 px indentation, an inset fill, and trailing eye/lock controls on hover, focus or when engaged. Drop before/after with an insertion line and into a frame with a target highlight. [Left sidebar and layers][figma-left] · [Docked layers example](../../.screenshots/research/figma-ui3-docked-sidebar.png)
- **Menus.** Group related commands with thin rules. Lead with icons where they improve recognition and right-align shortcut hints as quiet plain text. A submenu uses a trailing chevron. Anchor a context menu at the pointer, tool menus above the toolbar, and the main menu to the app mark. Figma’s zoom percentage opens view options, including zoom, pixel grid and property labels. Slate can group Fit, Selection and 100% first and display modes next. Use Escape to dismiss, arrows to navigate, and restore trigger focus. [Figma zoom and view][figma-zoom] · [UI3 kit menu treatment][kit-metrics]
- **Canvas feedback.** The official image-editing example shows a thin blue bounding box, small square handles and a blue `800 × 600` badge centered below selection. The secondary image toolbar sits just above the main toolbar and offers Crop, Select area, Remove background and Edit with prompt, with more actions behind a menu. Slate can use a 1 px outline, 6–8 px visible white handles with larger hit targets, and a 16 px tall size badge. Keep smart guides visually distinct from active selection. Pink or red spacing hints appear in some Figma interactions, but the exact smart-guide colors across modes are (unverified). Use immediate hover and snap feedback. A 450 ms first-tooltip delay, faster adjacent tooltips and roughly 100 ms color transitions are Slate targets. Exact Figma animation/timing is (unverified). [Figma geometry][figma-geometry] · [Figma image editing][figma-image] · [Selected image example](../../.screenshots/research/figma-ui3-image-actions.png)

## B. Node-based image workflows

### Figma Weave (formerly Weavy)

**Import and connect.** Drag files into the canvas to create separate media items, or use an Import node to group several files. The compositor docs also show paste as a media entry point. Nodes use left inputs, right outputs and type-colored links. Drag an output onto a compatible card and Weave picks the first available compatible input. Additional inputs appear as wires arrive. Dropping an output on empty canvas opens a node-creation menu. Multi-selecting media and dragging one edge connects the group, and double-clicking a text handle creates a connected Prompt node. The exact menu for removing a single dynamic reference is (unverified). [Weave media][weave-media] · [Connections][weave-wires] · [Connection shortcuts][weave-delights] · [Compositor][weave-compositor]

**Configure and review.** Search node types with Tab, right-click, or the library. Prompt nodes and model nodes are separate reusable pieces. Some nodes accept direct user input, and model-specific settings such as aspect and guidance appear in the right inspector. Generated images appear on model/media cards with a single-item view or a gallery. The full-screen gallery offers run information such as prompt, settings and seed. Dedicated nodes support image editing, enhancements and transformations. Published workflows wrap exposed sources and an explicit Output node into a short form and can be launched directly on a Figma Design image. The end-to-end screenshot shows dark neutral cards, thumbnails and wire colors sized for tracing a branch. [Node anatomy][weave-nodes] · [Gallery and provenance][weave-gallery] · [Reusable tools][weave-tools] · [Design integration][figma-weave-tools] · [Official workflow image](../../.screenshots/research/figma-weave-editor.png)

### Figma Design image tools and Figma Make

Make an image lives in the toolbar. Type in the composer, select the model/aspect options, and attach refs from the canvas, upload, or drag files into the prompt box. Pasted design-layer imagery can be attached through an on-canvas plus button, and the workflow guide explicitly shows multiple images. Output can fill a target layer. Hover to preview model options in place, or place options side by side. The current help describes one result per selected model in comparison mode. The selection-aware toolbar exposes prompt edits, crop, area selection, background removal and additional actions including expansion, resolution boost and vectorization. Figma Make is a separate prompt-to-interactive-app/prototype product. It accepts design attachments or pasted frames, which is relevant to context transfer. [Figma image tools][figma-image] · [Figma workflow exercise][figma-image-exercise] · [Figma Make FAQ][figma-make]

### FLORA (florafauna.ai)

FLORA uses media-first text/image/video/audio blocks and a large preview on the canvas. Image nodes can import or generate content. Connect text and image blocks downstream, and reorder multiple connected inputs on the receiving node. Available inputs, image settings and model behavior depend on the target. Its reusable Elements panel keeps subject, style and asset references available across runs. Style presets can be model-native or turned into a text description on other models. Review generations opens a single-image or grid view with result-level color tags. The selection toolbar holds node actions. Exact clipboard behavior in the main graph, empty-drop node-picker behavior and individual image tool placement are (unverified). The optional FAUNA chat separately accepts pasted or dropped image references. [FLORA canvas][flora-canvas] · [Canvas controls and review][flora-docs] · [Styles][flora-styles] · [FAUNA][flora-fauna]

### Krea Nodes

Krea shows Prompt and image/model cards wired left to right, with type-colored handles, direct instructions, model and settings controls, and an inline result. Dragging from a handle exposes compatible options. One prompt can fan out to several models for comparison. An upscale or edit can be another downstream step, and the full chain can become a simple app with chosen fields. The Academy illustrates an image count and resolution on a generator. Moodboards and the general image/edit tools have their own reference and history surfaces. Clipboard paste, the exact empty-drop gesture, dynamic reference rows and run-history behavior inside Nodes are (unverified). [Krea Nodes][krea-nodes] · [Krea Academy][krea-academy] · [Prompt-to-Workflow][krea-prompt] · [Model comparison image](../../.screenshots/research/krea-model-comparison.webp)

### Freepik Spaces (now documented as Magnific Spaces)

Upload opens a file picker and creates one Creation node per file. Assets can be dragged from the personal library to the canvas to create the same kind of source node. Input and output ports are typed, with single-port replacement and multiple connections on supported inputs. Dropping a wire in empty space opens compatibility-filtered Spotlight and choosing a node creates and wires it. A Text node can feed several generators. Image Generator supports model, aspect, count, text and references, with capabilities depending on model. Sources, generated outputs and asset history connect to other tools such as Upscaler. A List utility maps over batches and the node action bar exposes contextual next steps. Reference slot presentation is model/node-specific. Clipboard paste behavior (unverified). [Spaces overview][spaces] · [Media nodes][spaces-media] · [Connections and node actions][spaces-connections] · [Image nodes][spaces-images]

### ComfyUI

Load Image imports through a file selector and exposes Image and Mask outputs. A typical text-to-image graph wires encoded text conditioning to a sampler, decodes a latent, then previews or saves it. Model, dimensions, batch size, seed and guidance are explicit. Image-reference counts are defined by the particular conditioning, control or batch nodes and model. This makes provenance and reusable workflows clear at the cost of many obligatory steps. Canvas paste of arbitrary photos and the exact release-to-search gesture vary by frontend/version (unverified). Preview/Save Image are explicit result sinks and image enhancement relies on graph nodes. [First generation][comfy-first] · [Load Image][comfy-load]

### tldraw image-pipeline starter kit and tldraw computer

The starter kit documents 17 nodes, typed ports, input/processing/output groups, parallel graph execution, an image input, prompt, generation settings, previews and download-style output. The demo backend uses Replicate. Slate already adapts its shape, edge and execution ideas and runs through its own subscription-based provider. The working code in Slate already handles compatible connection snapping and an empty-canvas picker, so the useful change is a larger drop target and a direct attachment path. The earlier tldraw computer prototype demonstrates connecting on-canvas values to visual computations, and the current public landing page does not document detailed import, slot or media history behavior (unverified). [Starter kit][tldraw-pipeline] · [tldraw computer][tldraw-computer] · [Slate picker](../../src/pipeline/PipelineUi.tsx) · [Slate drag state](../../src/pipeline/PointingPort.ts)

### Visual Electric

Historical reference. Visual Electric announced a shutdown within 90 days of its October 2025 team acquisition by Perplexity. Its workflow put prompt-driven generations and image edits on an infinite canvas. The product’s feature announcement describes an Art Director interface and model updates. Take the spatial pattern of keeping a source and its variations together, with contextual editing. Exact clipboard intake, multiple reference UI, history controls and release behavior could not be verified from an active product (unverified). [Acquisition and shutdown reporting][visual-electric] · [Visual Electric feature announcement][visual-electric-release]

### Recraft

Recraft Studio combines prompt, model/style, canvas dimensions, count and color controls in a generation panel. Its custom style workflows use example images and support saved reusable styles. V4 Styles conditions on references for consistent output. The documented palette tool accepts picker or hex entry, extraction from a photo, and random suggestions. The UI shows image colors separately from background and saved palettes. Results remain canvas assets with refinement tools such as recolor and upscale, and Recraft’s tools also cover background removal and vectorization. The generation UI is form-driven, with progressively disclosed style and palette pickers. Reference limits, paste behavior, model compatibility and history retention should be checked per mode before borrowing a specific number. [Recraft V4 Styles][recraft-v4] · [Brand style tools][recraft-style] · [Palette workflow][recraft-colors] · [Recraft tools][recraft-tools] · [Palette UI example](../../.screenshots/research/recraft-palette-editor.png)

### Ideogram and Midjourney

- **Ideogram.** Studio allows pasted or dropped media, upload and library entry. The current app attaches edit references from a picker/paperclip with capacity depending on model. Studio’s edit guide specifies up to 14 attachments in the documented tool. Ideogram 3.0 separately offers up to 10 style references with Auto/General style, and 4.5/4.6 treat attached images as edit inputs. The prompt can describe each image’s role. Settings include model, aspect, count and model-specific styling. Studio has layer and version workflows. Library exposes Remix, background removal, upscale, Describe and reuse. [Create][ideogram-create] · [Style refs][ideogram-style] · [Studio][ideogram-studio] · [Library][ideogram-library]
- **Midjourney.** The web Imagine bar has a media tray for uploads and prior images. Drag multiple items into named roles such as Style Reference or Image Prompt. A style ref influences the look, while a curated Moodboard becomes a named aesthetic profile reusable across prompts. Inline text and feature/model-specific parameters set aspect, style intensity and related options. The results detail view hosts variation, remix, upscale and reuse controls. The Editor accepts external images. This presents references as a tray under the prompt and keeps reusable aesthetic direction in a named preset. [Style reference][midjourney-style] · [Moodboards][midjourney-moodboard] · [Output actions][midjourney-actions] · [Editor][midjourney-editor]

### Best pattern for Slate

**Start from the current graph.** The baseline Slate UI has Prompt, Combine, Load Image, Generate and Preview. Generate exposes five fixed reference inputs, requires an upstream prompt and shows status. Load Image accepts file drops and can reuse a selected local image. Preview shows a thumbnail strip and places the whole current batch on the canvas. Compatible port snapping and a typed empty-drop picker already exist. Square/wide/tall and 1–4 results are the baseline options. The checkout gained a higher reference cap and a separate SVG output mode during research. Drive the tray and preset options from the shared generation contract so the interface follows those capabilities. [Node definitions](../../src/pipeline/model.ts) · [Node cards](../../src/pipeline/NodeShapeUtil.tsx) · [Execution](../../src/pipeline/ExecutionGraph.ts) · [Generation contract](../../shared/pipeline.ts)

| Node | Everyday role | Connection behavior |
| --- | --- | --- |
| **Bild erstellen** | Main card with multiline prompt, ordered reference thumbnails, format/count, Run and the latest output. Optional details live in the inspector. | One text input, one appendable image reference collection, one image output. Inline prompt is available immediately. When wired, show the upstream prompt as read-only with its source name and allow explicit unlinking. |
| **Bildquelle** | Optional explicit card for a file, selected local image, prepared kit asset or one result. Preview and source name are visible. | One image output. Existing canvas images can serve as references through the attachment action. That action can create a small source card when the user explicitly wants a visible branch. |
| **Prompt** | Reusable text and brand directions, including branches that share a brief. | One text output. An `Als Prompt-Knoten auslagern` action preserves text and adds the wire. |
| **Prompt kombinieren** | Advanced ordered merging of upstream text and kit fragments. | Repeatable text in, one text out. Show names and order. |
| **Vorschau** | Optional pinned watcher for comparing multiple branches or displaying a result elsewhere. | Image input. First generation and final placement work directly from Generate. |

**Reference interaction.** Show occupied rows or chips with a thumbnail, short label, grab handle, and remove action. At the end show one `+ Referenz`, plus a count against the supported limit. Give the first slot a clear label even when empty. Use three optional semantic roles for composition, style and subject/logo, with a generic default. Roles are prompt annotations on the current provider. Drag to reorder, support a keyboard move command, and carry the order into execution. Keep visible wires tied to stable reference IDs as rows move, and allow file/upload/brand attachments to share the same ordered list as wired nodes. During migration, preserve `ref-1` through `ref-5`, prompt connections and the resolved image order in saved boards and bridge commands.

**Wire behavior.** Highlight compatible cards when dragging. A drop anywhere on the eligible card resolves to its first compatible slot, while an explicit handle resolves to that slot. Single-value replacement gets a distinct preview. Append a reference to the end and show a count-limit hint when full. On empty canvas, open the existing typed picker under the pointer with the most relevant option first and focus its search. Create the node and bind the edge in one undoable operation. Escape or an incompatible drop cancels the gesture. Offer a click/keyboard counterpart through the same command model. Preserve cycle checks and useful feedback for locked or unavailable targets.

**Paste and drop.**

1. On bare design canvas, paste or drop produces a normal image layer. In a prompt text field, text paste keeps editing the prompt.
2. On the generator or its reference tray, drop or paste a file to append a thumbnail. The operation reuses a stored asset URL where possible. A multi-file drop fills remaining capacity in a deterministic order and reports any images left unattached.
3. On selected canvas images, **Als Referenz verwenden** offers **Neuer Generator** and compatible existing ones. With a new generator, focus the prompt, place the card near its source inside the visible working area and attach the selection in order. With an existing generator, append the selection.
4. Support **Bild auswählen** from the node and from the contextual action menu. Bring in one local asset record per import, give it a stable ID and reuse it across cards and placed canvas images. Failed import keeps existing references available for retry.

**Settings.** Put icon-backed format, 1–4 results, and a preset selector on the card. Default to the existing square and one result. Save presets as named starting values for format, count, prompt fragments, kit palette and reference IDs/roles. Use the existing backend capabilities to determine what is available. The project already uses ChatGPT subscription-backed generation, so a model selector only adds value when the existing path supports a real alternative. Palette chips contribute explicit color guidance to generation. A fill action applies exact hex values to design layers.

**Results.** Put a large current result on the card and a thumbnail strip below it when a run yields several images. Put **Auf Canvas legen** and **Als Referenz verwenden** on the active result. Add **Alle platzieren** for comparing a batch, and **Varianten** to create a prefilled branch that leaves the source intact. Keep the last successful result visible during new runs; show queued/running/cancelled/error state inline and offer retry. Add a compact result-history drawer when revisiting prior runs is part of the workflow. Store run ID, effective prompt, ordered references and roles, preset revision, aspect, count, output IDs and status. Expose upscaling and background removal only with a real supported operation. Place results next to the generator only on request, preserving the canvas as a presentation space.

**Acceptance checks.** From an existing eagle image, open a generator with it attached in two actions, type locally and reach the first reviewable variant without wiring required steps. From a graph, drop a source wire on the generator body, add two references, reorder, undo, reload and verify that both the graph and run use the same order. Check that running then cancelling, retrying or reopening a board preserves previously successful results. Cover representative operations in the CLI/bridge, including reference attach/remove/reorder, preset apply, result place/branch and stable IDs in structured reads. Validate dark/light, keyboard, small viewports and capture mode, including all overlays and the license badge. Review existing boards before migrating node props and bindings.

## C. Brand-identity tooling and a Brand Kit for Slate

| Reference | Pattern worth borrowing |
| --- | --- |
| Figma variables, styles and libraries | Named variables have collections and modes and can carry aliases to semantic roles. Styles package property sets and appear in a style picker. Published libraries support applying shared assets and deliberate updates. Start with a small named collection and a picker reachable from Fill and Typography. [Variables][figma-variables] · [Tokens and styles][figma-variable-styles] · [Libraries][figma-libraries] |
| Recraft | Saved style references, saved palettes, exact hex entry, extraction from a sample image, and a separate background swatch. Retain the palette and any relevant images under one reusable preset. [Color workflow][recraft-colors] · [Style workflows][recraft-style] · [Palette editor](../../.screenshots/research/recraft-palette-editor.png) |
| Frontify | Central Essentials for colors and typography, plus a logo library with variants, copy/download and background previews. Pair each asset with a concise usage note and role. [Essentials][frontify-essentials] · [Logo library][frontify-logo] |
| Brandpad | Web guidelines put real assets and their guidance on the same page. Treat the guidelines as an option for publishing the working kit after decisions are made. [Brandpad features][brandpad] |
| Coolors | Lock accepted colors, alter the remaining palette, reorder, edit and export. Start with named swatches, drag-to-reorder and single-click hex copy. [Generate a palette][coolors] |
| Khroma | A personalized color browser presents the same combination in type, gradient, palette and image previews. Use a simple text-on-background preview and a saved candidates area for brand evaluation. [Khroma][khroma] |
| Adobe Firefly | Style reference controls appearance. Composition Reference, historically called Structure Reference, controls arrangement and shape. Both expose reference upload and strength where supported. Use explicit roles and a preview thumbnail. Only show weights when the provider exposes a real strength control. [Style reference][firefly-style] · [Composition reference][firefly-composition] |

### Compact panel

Use the left sidebar’s second destination, **Marken-Kit**. A chip in the generator opens the same data in a compact picker. Keep one board-linked kit initially and allow an explicit reuse/import path when the website board needs it. Store user-chosen references as stable asset links with visible thumbnails. The working proposal uses labels below. Actual colors, artwork and text roles remain design decisions.

| Section | Contents and one-click uses |
| --- | --- |
| **Farben** | Named ordered semantic swatches, e.g. Hintergrund, Text, Akzent. Hex, optional usage note, copy/apply to selected design layers, and `Als Palette verwenden` for generation. Show a foreground/background contrast preview and allow saving a candidate. |
| **Typografie** | Display, Body and Mono with Geist Serif, Geist and Geist Mono candidates. Store family/weight/size/line height/tracking. Preview with human-readable type samples and apply to selected text. In generation, use typographic direction as text, and place exact brand typography as editable design layers. |
| **Logos** | Crest master and variants such as monochrome, light and dark. Show thumbnail, asset name, format and short note. Drag or place the exact asset. Add as a reference using a distinct action. Use vector originals for final brand artwork when available. |
| **Referenzen** | Thumbnail grid with Style, Composition and Subject roles and short usage notes. Export/reuse IDs in workflows. Add from image selection through **Zum Marken-Kit**. |
| **Presets** | Named bundles of palette, reference roles and prompt fragments, with optional format/count. Example directions for exploration: **Wappenstudie** and **Website-Hero**. Applying a preset previews its effects and exposes the added chips. |

Use stable IDs and keep drafts distinct from published or approved selections only when the workshop needs that state. Generate can resolve the current kit on preset apply, then stores the values actually run. Surface missing asset links and capacity overflow before Run. Exact colors, type and crest assets remain directly placeable on design layers. Model output can provide exploratory imagery and alternate treatments.

## Top 15 concrete changes for Slate, ranked by impact and effort

Impact reflects the branding workflow and editor polish. Effort is relative to the current code. S means mostly surface or command work, M spans editor state and UI, and L spans schema, persistence or several workflows.

| Rank | Change | Impact | Effort | Acceptance signal |
| ---: | --- | --- | --- | --- |
| 1 | Add an inline prompt and clearly labeled Run on Generate. | Very high | S–M | A new generator runs with text typed into its card. |
| 2 | Add **Als Referenz verwenden** to selected images. | Very high | M | Existing canvas assets can seed a new or existing generator without re-upload. |
| 3 | Put latest result and thumbnail strip on Generate. | Very high | M | Single-result placement and batch placement work directly from its card. |
| 4 | Replace five permanent reference labels with ordered thumbnail attachments. | Very high | M–L | A new generator shows one Add action, and a migrated board still resolves legacy references in order. |
| 5 | Redraw the primary toolbar icon family on the Slate 16×16, 1.25 px rounded grid. | High | S–M | Move/frame/rectangle/pen/text/image/note/actions have coherent optical weight at 1× and 2×. |
| 6 | Dock both sidebars and add a lightweight Minimize UI state. | High | M | Effective canvas bounds follow visible rails, and collapsed controls are one action away. |
| 7 | Accept compatible body drops and keep the typed picker under the drop point. | High | M | No tiny-port targeting required. An empty drop creates and wires in one undo step. |
| 8 | Compact inspector fields and remove redundant chrome in both themes. | High | S–M | 24 px inputs, concise selection header, obvious error/keyboard focus states. |
| 9 | Add direct paste, drop and batch attaching to the reference tray. | High | M | File intake and asset reuse display the same ordered references and expose overflow. |
| 10 | Introduce a compact Brand Kit with named colors and crest assets. | High | M | Colors apply instantly and the crest can be placed or attached from the kit. |
| 11 | Introduce named generation presets and effective prompt preview. | High | M | A preset populates format, count, references and prompt fragments as visible choices. |
| 12 | Refine layers hierarchy, selection tint, focus and drag indicators. | Medium–high | S–M | Users can distinguish selection, reorder and reparent targets at a glance. |
| 13 | Move pipeline entry into one compact toolbar action and align tooltip/menu behavior. | Medium–high | S–M | `Bild erstellen`, app commands and group tools remain easy to find by mouse and keyboard. |
| 14 | Replace the native picker with an anchored inspector color panel and kit swatches. | Medium–high | M | Hex, opacity, picker and named colors share one consistently themed control. |
| 15 | Persist run history and support **Varianten** from recorded results. | High | L | A user or agent can inspect a prior run and branch from the exact selected image. |

## Sources and reference images

The screenshots are public reference material. Paths point to the local, gitignored research directory.

| Image | What to inspect | Published source |
| --- | --- | --- |
| [Dark editor](../../.screenshots/research/figma-ui3-editor-dark.png) | Docked layout, dark panel vs canvas contrast, page settings and blue active tool. Earlier UI3 File/Assets arrangement. | [UX百科网 learning series][dark-editor] |
| [Light toolbar](../../.screenshots/research/figma-ui3-toolbar.png) | Split controls, silhouettes, filled Move state, Actions and the mode switcher. | [Figma toolbar help][figma-toolbar] |
| [Light properties](../../.screenshots/research/figma-ui3-properties.png) | Frame controls, grouped numbers, tabs, section rules and action placement. | [Figma properties help][figma-right] |
| [File and layers](../../.screenshots/research/figma-ui3-file-layers.png) | Newer left rail, file header, page list and selected layer. | [Figma navigation help][figma-left] |
| [Docked layers detail](../../.screenshots/research/figma-ui3-docked-sidebar.png) | Selection and descendant tints, indented tree and the dock seam. | [Figma UI3 decisions][figma-decisions] |
| [Editor regions schematic](../../.screenshots/research/figma-ui3-overview.png) | Navigation rail and sidebar boundary at the left of the canvas. | [Figma navigation help][figma-left] |
| [Light editor and image actions](../../.screenshots/research/figma-ui3-image-actions.png) | The minimized workspace, blue handles, size badge and contextual image controls above the toolbar. | [Figma AI image help][figma-image] |
| [Weave editor](../../.screenshots/research/figma-weave-editor.png) | Real branching graph with prompt nodes, input images and model output cards. | [Connecting Figma and Weave][figma-weave-blog] |
| [Weave workflow thumbnail](../../.screenshots/research/figma-weave-workflow.avif) | Marketing diagram of a prompt feeding several models and processes. | [Figma Weave][weave-home] |
| [FLORA image node](../../.screenshots/research/flora-image-node.avif) | Image-first card, short name and left/right add handles. | [FLORA canvas][flora-canvas] |
| [FLORA Elements](../../.screenshots/research/flora-elements.avif) | Branded Assets gallery with remove controls, capacity and category. | [FLORA canvas][flora-canvas] |
| [Krea chained cards](../../.screenshots/research/krea-chained-nodes.webp) | Product illustration of chaining media across models. | [Krea Nodes][krea-nodes] |
| [Krea comparison](../../.screenshots/research/krea-model-comparison.webp) | Product illustration of a prompt feeding several model results. | [Krea Nodes][krea-nodes] |
| [Recraft palette editor](../../.screenshots/research/recraft-palette-editor.png) | Swatches, exact color and saved palettes next to generation settings. | [Recraft color example][recraft-pink] |
| [Recraft palette result](../../.screenshots/research/recraft-brand-colors.webp) | Illustration of the palette attached to an output. | [Recraft color workflow][recraft-colors] |

[figma-tokens]: https://developers.figma.com/docs/plugins/css-variables/
[figma-redesign]: https://www.figma.com/blog/behind-our-redesign-ui3/
[figma-decisions]: https://www.figma.com/blog/our-approach-to-designing-ui3/
[figma-rollout]: https://www.figma.com/blog/making-the-move-to-ui3-a-guide-to-figmas-next-chapter/
[figma-kit]: https://www.youtube.com/watch?v=nkWSx7kdibo
[figma-kit-file]: https://www.figma.com/community/file/1486123838948777078
[figma-inter]: https://www.figma.com/blog/the-birth-of-inter/
[font-inspect]: https://font-inspector.com/fonts-used-by/figma
[kit-metrics]: https://bromso.github.io/figma-plugin-template/docs/guides/theming
[editor-teardown]: https://refpath.github.io/nuif/research/items/figma-ui3-editor-layout.html
[dark-editor]: https://www.uxbaike.com/post/33878/33950
[figma-left]: https://help.figma.com/hc/en-us/articles/360039831974-Explore-the-navigation-bar-and-left-sidebar
[figma-right]: https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar
[figma-minimize]: https://help.figma.com/hc/en-us/articles/41414918021271-Hide-or-minimize-the-UI
[figma-toolbar]: https://help.figma.com/hc/en-us/articles/360041064174-Access-design-tools-from-the-toolbar
[figma-actions]: https://help.figma.com/hc/en-us/articles/23570416033943-Use-the-actions-menu-in-Figma-Design
[figma-geometry]: https://help.figma.com/hc/en-us/articles/360039956914-Adjust-alignment-rotation-position-and-dimensions
[figma-eyedropper]: https://help.figma.com/hc/en-us/articles/27643269375767-Sample-colors-with-the-eyedropper-tool
[figma-zoom]: https://help.figma.com/hc/en-us/articles/360041065034-Adjust-your-zoom-and-view-options
[figma-image]: https://help.figma.com/hc/en-us/articles/24004542669463-Generate-and-edit-images-with-Figma-AI
[figma-image-exercise]: https://help.figma.com/hc/en-us/articles/41159711083543-AI-workflows-collection-Bring-imagery-into-your-designs
[figma-make]: https://help.figma.com/hc/en-us/articles/31722591905559-Figma-Make-FAQs
[figma-weave-tools]: https://help.figma.com/hc/en-us/articles/40779260614935-Use-Weave-tools-in-Figma
[figma-weave-blog]: https://www.figma.com/blog/connecting-figma-and-weave/
[weave-home]: https://weave.figma.com/
[weave-media]: https://help.weavy.ai/en/articles/14653652-working-with-media
[weave-wires]: https://help.weavy.ai/en/articles/14688276-connecting-edges-wires
[weave-delights]: https://help.weavy.ai/en/articles/15263628-new-figma-weave-delights-4
[weave-compositor]: https://help.weavy.ai/en/articles/15887786-compositor-node
[weave-nodes]: https://help.weavy.ai/en/articles/12292386-understanding-nodes
[weave-gallery]: https://help.weavy.ai/en/articles/12292408-media-gallery
[weave-tools]: https://help.weavy.ai/en/articles/12267755-tools
[flora-canvas]: https://flora.ai/product-canvas
[flora-docs]: https://docs.flora.ai/editor/canvas
[flora-fauna]: https://docs.flora.ai/editor/fauna
[flora-styles]: https://docs.flora.ai/faqs-how-to.../styles
[krea-nodes]: https://www.krea.ai/features/nodes
[krea-academy]: https://www.krea.ai/enterprise/academy/intro-to-krea
[krea-prompt]: https://www.krea.ai/blog/prompt-to-workflow
[spaces]: https://www.magnific.com/ai/docs/spaces-overview
[spaces-media]: https://www.magnific.com/ai/docs/media-nodes
[spaces-connections]: https://www.magnific.com/ai/docs/nodes-and-connections
[spaces-images]: https://www.magnific.com/ai/docs/image-nodes
[comfy-first]: https://docs.comfy.org/get_started/first_generation
[comfy-load]: https://docs.comfy.org/built-in-nodes/LoadImage
[tldraw-pipeline]: https://tldraw.dev/starter-kits/image-pipeline
[tldraw-computer]: https://computer.tldraw.com/
[visual-electric]: https://techcrunch.com/2025/10/02/perplexity-acquires-the-team-behind-sequioa-backed-ai-design-startup-visual-electric/
[visual-electric-release]: https://www.linkedin.com/posts/visualelectric_we-just-launched-%F0%9D%9F%AD%F0%9D%9F%AC-%F0%9D%97%A1%F0%9D%97%B2%F0%9D%98%84-%F0%9D%97%99%F0%9D%97%B2%F0%9D%97%AE%F0%9D%98%81%F0%9D%98%82%F0%9D%97%BF-activity-7323368066245894145-tKoU
[recraft-v4]: https://www.recraft.ai/blog/meet-recraft-v4-styles
[recraft-style]: https://www.recraft.ai/blog/new-tools-for-brand-style-consistency-and-control
[recraft-colors]: https://www.recraft.ai/blog/how-to-generate-ai-images-in-specific-colors
[recraft-tools]: https://www.recraft.ai/apps
[recraft-pink]: https://www.recraft.ai/blog/pink-in-design-hex-code-rgb-cmyk-values
[ideogram-create]: https://docs.ideogram.ai/create/create
[ideogram-style]: https://docs.ideogram.ai/create/style-reference
[ideogram-studio]: https://docs.ideogram.ai/edit/studio
[ideogram-library]: https://docs.ideogram.ai/organize-and-share/assets
[midjourney-style]: https://docs.midjourney.com/hc/en-us/articles/32180011136653-Style-Reference
[midjourney-moodboard]: https://docs.midjourney.com/hc/en-us/articles/39193335040013-Moodboards
[midjourney-actions]: https://docs.midjourney.com/hc/en-us/articles/33329329805581-Modifying-Your-Creations
[midjourney-editor]: https://docs.midjourney.com/hc/en-us/articles/32764383466893-Editor
[figma-variables]: https://help.figma.com/hc/en-us/articles/14506821864087-Overview-of-variables-collections-and-modes
[figma-variable-styles]: https://help.figma.com/hc/en-us/articles/18490793776023-Update-1-Tokens-variables-and-styles
[figma-libraries]: https://help.figma.com/hc/en-us/articles/360041051154-Guide-to-libraries-in-Figma
[frontify-essentials]: https://help.frontify.com/en/articles/11991875-essentials
[frontify-logo]: https://help.frontify.com/en/articles/2730760-getting-started-with-the-logo-library
[brandpad]: https://brandpad.io/features
[coolors]: https://coolors-help.zendesk.com/hc/en-us/articles/360010581980-Generate-a-palette
[khroma]: https://www.khroma.co/
[firefly-style]: https://helpx.adobe.com/ca/firefly/web/work-with-images/generate-images/set-styles-for-image-generation.html
[firefly-composition]: https://helpx.adobe.com/my_en/firefly/web/work-with-images/generate-images/match-image-composition-to-reference-image.html
