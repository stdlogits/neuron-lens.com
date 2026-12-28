# Design

The site is drawn in Logprob, the design language of Standard Logits, which lives in
[`stdlogits/logprob`](https://github.com/stdlogits/logprob) as the package `@stdlogits/logprob` (pinned in
`package.json`). Its [`DESIGN.md`](https://github.com/stdlogits/logprob/blob/main/DESIGN.md) is the
design: principles, tokens, type, motion and pieces. The copy at the pinned version is
`node_modules/@stdlogits/logprob/DESIGN.md`. A change to Logprob lands there first and reaches this site
as a pin bump.

What the site draws for itself, in Logprob:

- Its spacing (`src/styles/site.css`): three steps on Logprob's scale, the same on every page. A group's rows (a picker's,
  a field and its hint, a label and its tokens) sit a group apart (`--space-group`, 8 px); the things in a section (a
  title, its picker, its figures, its search; a basket's title and its reads; a part's figure and its text) an item
  apart (`--space-item`, 24 px, 16 on a phone); sections (the intro, the atlas, the unit, its baskets and the columns
  they stack into on a phone, a page's parts, and the header from the page's title) a section apart
  (`--space-section`, 48 px, 32 on a phone). The footer sits two sections below the page's last part. Gutters between
  columns side by side, a control's own padding and spacing within a line keep Logprob's steps as they are.
- The model picker (`src/explorer/ModelPicker.svelte`, `Picker.svelte`): three rows for every model, its family, its
  size and how far it was trained (post-trained or base, or a family's named stage), a row with one option shown as a
  single pill. Where every family's rows fit, they are Logprob's segmented pills; where any would run off the row (a
  phone), all three stand as rows of one width and height: family and size as the system's menu in the pill's wash,
  with a chevron and 16 px type (a phone's browser zooms to anything smaller), and the training row as the segmented
  pill stretched across the row in equal parts. A row that changes shape fades in. On a phone MLP, Attention and Tokens
  take the row in equal parts too, and the explorer's three figures stand in one line across it.
- Pointing at the atlas (`src/explorer/Atlas.svelte`): a column's whole width is its bars' or cells', so a press beside
  the All field's cells takes the nearest in its row. A press is a tap until it moves 10 px (a touch; 6 for a pen, 3 for
  a mouse), so a fingertip's wobble across a phone's 10 px columns opens the unit under where it landed rather than
  scrubbing to the next layer; past that it scrubs. An unlabelled model's field takes taps before its cells are drawn,
  and the plot stands at the field's height while they load.
- The depth ramp per model (`depthColor`, `src/lib/models.ts`), which the explorer sets as `--tint`
  for the current layer, and its depth bands. A read other than the one its depth's label cards rest on is quiet
  (the whole read at reduced opacity, full again when pointed at or focused) and comes last.
- Yellow for synthetic neurons. Logprob has a second ramp for a second kind of thing (`--deep2` brass to `--late2` pale gold),
  and here the second kind is a neuron that was fitted to the model's activations and is no channel of its own: K and Q
  neurons, and an ungated head's OV neurons. Depth still runs along the ramp, so a colour says both what a unit is and how deep
  it sits. `tintAt` (`src/lib/units.ts`) is the one place that decides it, and everything that draws a unit asks it: its cell and
  strip, its page, mark, row, tip, node and links, its search result, its link card, and the colour Discord gives its preview.
  A part takes its colour from what it shows, so a rail still showing a yellow neuron's connections stays yellow while the page
  beside it has gone on to a violet one. As Logprob asks, the two ramps are never mixed: the tint glides as depth
  changes, and between ramps it leaves and arrives as content does (`src/explorer/accent.ts`; halfway from violet to yellow
  is a grey on neither). The site's own mark, pages and social card keep the first ramp.
- The marks of the kinds (`src/explorer/UnitMark.svelte`, and the graph's in `graph/layout.ts`). The MLP's are round and
  attention's cornered at a quarter of the shorter side, as Logprob's tile is. An MLP neuron is a dot; an OV neuron a tile of the dot's
  area; a QK neuron that tile turned a quarter, a rounded diamond, its corner easing from 12% at 5 px to 25% from 10 px up, so a
  small one stays crisp and a large one reads as a tile's relative. A QK neuron is one channel of a DeltaNet's keys and
  queries alike, so its diamond is whole; softmax attention's keys and queries are fitted a side each, so a K neuron is the
  diamond's top half (▲) and a Q neuron its bottom half (▼), and only the two together make a match. A half is cut from a
  diamond a little larger than a QK neuron's, so it weighs as much beside one. A head is a slab, an expert a pill and a
  token a cross (×). Shape says the kind and colour whether it is synthetic, so an ungated head's OV neuron is a yellow tile.
- The mark (`public/favicon.svg`), described in Logprob's DESIGN.md.
- The social card (`public/card.webp`), which is not one of Logprob's painted cards: a still from the title slide of a
  Standard Logits talk, every one of Qwen3.5-2B's neurons as a light on the dark paper, placed along a river and
  coloured by its layer, with the name over it in Wix Madefor Text and nothing else. The depth ramp is still its only
  colour.
- Daughter's page (`src/daughter`, AGENTS.md "Daughter") and its card (`public/card-daughter.webp`), which leave Logprob's
  colours and faces for those of OpenAI's poetry sampler: warm paper and its red by day, indigo paper by night, and the
  name alone still in Wix Madefor Display. Nothing of it is used elsewhere on the site.
- A unit's link card (`src/explorer/LinkCard.svelte`, the unit's address with `?card`): the picture a shared link to an
  MLP neuron or a head carries where the project draws them. Flat paper in the dark tokens, like the social card: the
  unit's pill and the site's name in one row, its label as the main wording (without the examples it ends on, and in
  the text face's italic where it is lent), what it fires on and what it makes the model say as tokens under their
  captions, and at the foot the explorer's own atlas, squashed into a strip, with the unit's layer lit and the unit
  marked. The light over the atlas is the unit's layer colour and the card's only effect.
- The card of a unit's connections (the same component, `?card=circuit`), which Discord shows, since its own text
  already carries the unit's words: the explorer's rail itself, laid out for a card. Its graph at true depth fills the
  left column, as large as fits, with the unit's own layer on the scale in ink and a little light about the links;
  on the right, under the same row and the unit's label, the three strongest of Driven by and of Drives and two
  Siblings, a line each. The rail's tools and mix stay out.
- The header's placement of `ThemeButton`, and the tip letting presses through to what it covers, so a tip left over
  the atlas never takes the next click (Logprob's `base.css` should carry this; the site's rule stands in until it does).
  At 400 px and narrower the header leaves Credits to the footer, so the mark, Guide, About and the theme fit a 320 px
  screen.
- The words a page carries for readers that run no script (`.summary`, `src/styles/site.css`): the site's summary, a
  model's, a layer's or a unit's own words (`scripts/site/unfurl.js`), or About, the Guide and Credits whole. Plain
  prose on the page's spacing, its links underlined in ink; never seen where script runs, except put into the page
  (`data-shown`) where the first view can't load (`src/lib/snapshot.ts`).
- The Guide (`src/pages/Guide.svelte`), a reading page like About, in its `Part`s: how to use the site in research,
  from an assistant and from code. Its code is set as Logprob sets all text, since Logprob has no monospace: the text
  face at `--type-small` with tabular numbers, on `--wash` in a box's radius, a long line scrolling inside its block,
  never the page.
- Keys named only where there are keys (`src/lib/keys.svelte.ts`): the explorer's foot (j, k, /, r), the search's "/"
  and tips naming a key show once the viewer has a mouse or trackpad, or presses a key outside a text field; a phone or
  a tablet on its own never shows them.
- A pruned model's MLP neuron, OV neuron or QK neuron, or its parent's, names its counterpart at the end of the
  unit's meta line, after its tags
  (`src/explorer/unit/UnitBar.svelte`): "From Qwen3-8B L20n10768", "Likely from" where only the weights say so, "Kept
  in Qwen3-4B as …", "Cut from Qwen3-4B", and for a near-silent neuron the group it belongs to, unlinked. The neuron's
  ID is a link in the Credits page's underline (2 px, `--wash2`, `--ink3` on hover); the tip says how the match is known.
- The translations Logprob draws (`src/lib/translate.svelte.ts`, installed with `setTranslator`).
- The atlas's motion (`src/explorer/Atlas.svelte`, `atlas/Scale.svelte`). The page's first plot arrives column by column
  from the left, as Logprob's motion says: bars a stack at a time, a field a layer at a time, in opacity and transform
  alone, so nothing still loading can hold it up. All's easiest bars stand in for its field only once that has been waited
  for 400 ms, and the field then arrives over them, each layer's bars giving way as its cells come, so there is one motion
  either way. After it, another model, or another unit, keeps the plot as it is until its units are in, then
  the bars move into theirs (240 ms): each layer's stack glides to its share of the width, a model with more layers
  bringing the new ones in from the right edge and one with fewer letting the rest slide off it and fade, while every
  bar takes its new strength and depth colour, new bars fade in and spare ones fade out. The layer numbers and band
  names glide with the columns, and the column wash with them. A field, a canvas a layer, gives way to the next over the same
  240 ms and curve, the one going as fast as the one coming and their inks added (`mix-blend-mode: plus-lighter`
  within the plots' own layer; laid over each other as usual, two half-faded plots let the page through), so the plot
  never pales between them, whether it is another model's or the same model's other tab; where the models
  differ in their count of layers both fields are scaled across meanwhile, so each layer's column glides to its new
  place as its number does, rather than two fields of different columns showing through each other. With nothing to
  draw yet the plot stands at the height it will have.
- The layers' view and the tokens' (`src/explorer/Explorer.svelte`). The two share nothing on screen (the atlas, its
  strips, the unit and its connections; the token map and the token), and each starts as washes until its first files
  are in. So on a change between them the last view stays as it was, over the next one's place, until the next has its
  first screen (the tokens' index and the token shown, or the unit shown) or 600 ms have gone; then the two crossfade
  over 240 ms, their inks added as the atlas's plots are, while the map's part and the panes' part each glide from the
  last view's height to the next one's. A change back before the last view has given way keeps it and drops the view
  that was never shown. Under reduced motion one view replaces the other at once.
- The search (`src/explorer/Search.svelte`, matching in `search/engine.ts`), as wide as the atlas under it. A word finds
  every pole whose labels hold it, of any kind of neuron, and the easiest MLP neurons' poles and the heads by all their words; an ID (or a unit's pasted address) opens its unit, and
  "L8" or "layer 8" its layer. Each word counts: units matching every word come first, and a title holding the whole
  phrase rises; a quoted phrase must be in the title. A word with nothing close is matched within a typo or two (≈), and
  a query that finds nothing offers what it might mean. Each result shows its own colour, the query marked in
  its title in that colour's wash (with the browser's highlights, so the title stays a `LabelText`), what it matched, and
  a track of where it sits in depth; chips narrow it to a kind (each kind of neuron, heads, experts, tokens), and it shows ten at a time. Every match lights
  on the atlas; the one arrowed to or pointed at is picked out there too. An empty field shows the recent searches (this
  browser only). ⌘/ctrl-click or a middle click opens a result in a new tab; a press outside puts the results away.
  Random (or r) opens a curated MLP neuron or a head at random. The button stands beside the examples only where it fits on
  their line; on a line of its own (a phone, or a model with no examples) it is left out, and r still works. The
  examples' row opens and closes with its model (240 ms, with the gap above it), so what is under the search glides to
  its place. Where the
  field's whole prompt would be cut (under 520 px) it says "Search words, IDs or layers".
  As the query changes, results that stay glide to their new places (240 ms), those that go fade (120 ms) and new ones
  rise; the chips' paper slides like a segmented control's, counts morph, and the notes open and close. On the atlas,
  a change of what is lit (a search) spreads out from the best match's layer, 10 ms a layer, at most 300 ms;
  a bar pointed at or looked at never waits, and moving into another model's units never sweeps. A result looked at for 180 ms starts loading its unit, so it opens ready.
  Reduced motion keeps the fades and drops the glides.
- Attention's neurons in the atlas (`Atlas.svelte`, `atlas/Kinds.svelte`). The Attention tab's All draws each layer's neurons as
  a band a kind, in the order the layer runs them: what finds a position (K over Q, as their marks' halves stand, or a
  DeltaNet's QK neurons) over what it carries (OV), 4 px apart, every cell one size. A model with both attentions gives each its
  own bands, and a layer leaves the other's empty (paper, no wash; its tip says why). The kinds stand beside the tabs with their
  marks, the open one in ink, as a legend that also picks; a mark whose ramp changes with the layer crossfades and one that only
  deepens glides.
- The strips under the atlas (`Members.svelte`): a head opens its neurons kind by kind, then the KV or QK head it shares, each
  named beside its units' mark and in their colour ("L20Q17 holds 128 Q neurons", "L21QK9 holds 128 QK neurons · read by
  L21V18, L21V19"). Blocks are named in capitals (an expert N, and a head by the weights it owns: a Q head, a V head, a KV head, a
  QK head) and units in lower case (n, ov, k, q, qk), so a name's letters say which it is.
- An attention neuron's page. Every kind has the three columns an OV neuron has, in one order, so a reader learns them once:
  Fires on (its own token); the other position its firing turns on, named by what that is to the kind (an OV or QK neuron Attends to, a Q
  neuron Looks for, a K neuron is Found by); and Writes. Its baskets keep that order, and Stream adds Writes; the columns
  stack under 600 px of the unit's width. Its contexts mark both positions, where it fired (⟦ ⟧, the hit's tint) and the other
  (⟪ ⟫, the lighter tint), keyed in words, with how far apart they are and the share in meta type under each. A synthetic
  neuron's bar says so once, as a tag, and its Weights say how surely its direction is found again.
- The unit and its connections by the width the explorer has (`Explorer.svelte`'s panes, container queries on the
  explorer, not the screen). Under 736 px (a phone, a narrow window, a tablet upright) one column: the unit first, its
  number, band and labels in the first screen under the atlas, then its baskets, then its connections, which the
  basket bar then ends with ("Connections", `unit/BasketBar.svelte`), so they are a tap away; from 600 px their lists
  stand beside their graph. From 736 px two columns: the connections on the left at the 340 px they have on a desktop
  (their controls need it), graph above lists, and the unit on the right with all it has, its own two columns from
  600 px of its width; from 1028 px the gap widens to a desktop's. Side by side, both columns are part of the page
  and scroll with it, the shorter one leaving blank space under it; nothing in them scrolls on its own.
  While the next unit loads, the last one stays where it is, and so do its connections: inert (they are the last
  unit's), and faint only once the wait is a long one (half a second, `FAINT_AFTER` in `src/explorer/hold.svelte.ts`:
  dimmed sooner, a quick switch showed the last unit, the last unit gone faint and then the next, which read as a
  flash), so neither pane stands empty between two units or two models and the page never
  shortens under a reader below them and pulls them up. The unit's ID changes at once where the address names the
  unit; at a place that names none (a tab, a layer) it stays the last unit's until the layer's list has picked one. Only a first load, with nothing to keep, shows still washes.
  The rail keeps its height (`src/explorer/hold.svelte.ts`) until the new graph has settled, and draws the last
  unit's graph, key, mix and lists as that unit's own model has them. The strips under the atlas wait the same way
  (`Members.svelte`): the last strip stays (faint after the same wait) until this place's head or expert and its layer's rows are known,
  and a place with no strip closes it at once. The new graph takes the last one's place once it has more than the
  unit alone (its first ring; the walk's first word is the unit by itself, a tenth of a second ahead of the rest, and a
  graph giving way to a lone mark emptied the rail), or 400 ms into its walk. Where the last graph held the new unit,
  what stays glides and the rest withdraws, as ever; where it didn't (another tab's, another model's, a step down the
  list), nothing stays to withdraw into, and the last graph fades where it stands for as long as the new one's rings
  take to open (`stage.ts`), so one dissolves into the other. A unit's inputs (Value and Gate, Query, Key and Value)
  open and close as a row that folds with the gap above it, the graph gliding to its place. The new graph's box is never shorter than what was
  there before until its walk settles, when it glides to its own height, once. A unit is shown as soon as its record
  is in: its labels, figures and firings at once, and each token a blank chip where it will stand until the model's
  vocabulary arrives (a megabyte, shared by a family's models), when the chips fill in place. Where the vocabulary is
  less than a quarter of a second behind the record the unit waits for it and is shown once, whole (blank tokens stand
  lower than their texts, so showing both would change the unit's height twice). A unit followed from its connections (a row, a
  mark, its card's link) opens at its start: the page glides up to the new unit's number, and puts it right once the
  places above it have settled. Under 600 px of the unit's width its bar keeps its switches on one row and its place in
  the list, previous, next and its link together on the next; its tags' dots hang in the gaps between them, so a tag
  that wraps never opens its line with one. The rail's switches (which connections, which input) span it in equal
  parts, How far and full screen sharing the last row.
- The connections graph (`src/explorer/graph/`): a band per layer down the page, each unit its kind's mark in its own
  colour (`tintAt`). An attention layer has two rows, its K, Q or QK neurons over its OV neurons. A link is as heavy as its
  flow, in the colour of its source, or grey and dashed where it pushes against. A key names the kinds it draws.
  A head is a node like a neuron, with links both ways. On a head's own page, what feeds it is what feeds the input chosen
  (Value, Query or Key). A path through any other head goes by its value, and a path into a head's query or key stops there,
  because what those set is where the head looks. In context attention's keys and queries are on the path (a9's idea):
  an OV neuron's read is its queries × its keys × its values, so a third of what passes through one goes by what it
  carries and two thirds by the K and Q neurons, or the slots, that found it: input → K, Q or QK neuron → OV neuron → output. The unit's own row, which no link reaches, holds its siblings, split
  evenly to its left and right, each on the side nearer what it shares: smaller marks, linked only to the parents and
  children they share with it, and lighting those and the unit's own links to them when pointed at. The rail lists them
  under Siblings, each with how many of the unit's sources (↑) and of what it feeds (↓) it shares. The rail shows only the layers the graph reaches, as far apart as
  ever, with the same room above its first row and below its last; the layer numbers down the left keep to them, and a ^
  at the top (a v at the bottom) stands for the layers left out, its tip saying how many.
- The full-screen graph (`src/explorer/graph/Navigator.svelte`, at a unit's address with `?graph`): the same marks, links
  and motion, opening at 1.5 times the rail's size and moved like a map (drag, scroll or the arrow keys; pinch,
  ⌘/ctrl-scroll, a double tap or the zoom buttons). A drag let go of while moving coasts. The view is held over the
  graph, whatever shape it has grown to: its edges stop just past the outermost marks and their titles (down, the
  topmost and bottommost; across, the widest in the rows on screen), so the screen never shows mostly nothing; a unit
  at the top or bottom of its graph is centred no further than that allows. A drag or a scroll past that gives like a rubber band (a scroll only a little, however long a trackpad coasts) and springs back. It never
  zooms out further than the whole graph. Back to the unit glides there. The page under it never scrolls or zooms,
  whatever the pointer is over (the bar, a tip), and the view fits what the screen shows (a pinch-zoomed page, a phone's
  keyboard), so the bar stays whole. Titles stay one size on screen at any zoom, through a pinch too, wrapped on the
  tip's frosted glass, and each sits where it
  touches no mark and no other title: the unit's first, then by flow, under its mark if it can, else over it or beside it.
  A title with no room waits for a closer zoom, and its tip still names it; a title is part of its unit's target. Rows
  are spaced for a two-line title under each mark at the opening zoom. The bar over it holds the unit, the views, the
  reach, Back and Find, with close at the top right; on a phone the views and reach take a row under the unit. Find
  (the search button, "/" or ⌘/ctrl-F) takes a unit's ID in any case (L8n344, n344, ov12, L8, Q3 or V3, N17; the earlier forms, mlp344 and h3, too; n17
  in a sparse model finds MLP neuron 17 and expert 17 both) or a word in a unit's title or among
  its labels (the word index): what it finds stays and rings once, the rest falls away, both spreading out from
  the middle of the screen, the view glides to take in what was found, and Enter steps from one to the next.
  The depth axis down the left names the bands; the credit sits at the foot, so a screenshot carries it.
- A tap (touch or pen) on a unit in either graph opens its card (`src/explorer/graph/Card.svelte`), the tip's words on
  the tip's glass low on the screen, with a button that goes there; a mouse's click still goes straight there.
- A unit's tip opens once, whole: its ID over its labels, never the ID first and the labels a moment later. In a field
  of the atlas the labels are the layer's rows', a megabyte read the first time a layer is pointed at, so the tip waits
  for them, and the unit the pointer rests on (40 ms) is named meanwhile by its own two records (the same words, a few
  kB), which are in before the tip is due; where neither can be had it is the ID alone (`Atlas.svelte`). In either
  graph a node is drawn before the walk has read its record: it has no tip until its label is in, the one pointed at is
  asked for ahead of the walk's turn, and once the walk is over a node with no label has its name (`Graph.svelte`).
- The graph's motion (`src/explorer/graph/stage.ts`), on Logprob's curve and durations, all on one clock so a link
  never parts from its nodes. Arriving: the unit swells in; its neighbours bud from it ring by ring (at most
  340 ms in all, strongest first, each link growing with its node); the links that make it a graph draw in behind them; the
  finished graph untangles.
  What stays glides, what goes withdraws into what it budded from, and any change takes over from wherever things are.
  A frame moves each mark by a transform alone, and draws the links as strokes on one canvas (`ink.ts`), in
  the navigator under its view so they stay sharp at any zoom, so a large graph moves as smoothly on a slow machine.
  In the navigator the canvas also paints each title's frosted glass (the titles are text alone), and a pan moves one
  layer holding the marks and the canvas by a translation, so panning paints nothing; marks don't take hover while the
  view moves, and during a pinch each title's own scale (set on it, not inherited, so no mark is restyled) keeps it one
  size on screen, while where the titles sit is worked out again only once the pinch rests.
  Reduced motion keeps the fades and drops the rest.
- The missing page (`src/pages/NotFound.svelte`, its kinds in `src/pages/missing/`) shows what is wrong with the
  address, as the router found it (`src/lib/missing.ts`), and plays it once, as the Standard Logits hero plays its list:
  it moves fastest through what matters least and slows where the answer forms; pointing, a tap or the arrow keys take
  over; reduced motion shows where it lands. Every kind ends on a headline whose slot is marked as the hero marks its
  token (the depth tint at 22%, in the wash where it names something the model doesn't have), one line, and the ways
  back. A page the router can't read: "404" drawn in 404 dots, each a Qwen3-8B MLP neuron whose label names an absence
  (`absent.json`, from `scripts/site/absent.mjs`), arriving in their layers and travelling into the figure while the
  name under it runs through a dozen and lands on L18n3025, the not-found neuron; a lens follows the pointer, and "In
  the model" sends the dots back to their layers; the way back offers the nearest real address when a fix is small. A
  model the site doesn't have: the hero's own list, the models ranked by a softmax of minus each one's edit distance
  from what was typed (Qwen3-8B first when nothing was, as a bare address means it), the slot running up it to the nearest, and the way back keeping the place in that model,
  clipped to its shape. A layer, an MLP neuron or a head past the model's shape: a ride along that axis on one clock
  (`motion.ts`), easing up to the last the model has, a hold, then on into the part that isn't there, landing on the
  number asked. Layers are the atlas's columns (each layer's MLP neurons at fourteen ranks, shaded as the atlas shades
  them); a layer's MLP neurons are a cell each, as the All field draws them, crossed by an ink playhead; a layer's heads are
  a column each of where it attends. What the ride passes lights up from dim; what isn't there arrives in the wash. The
  number counts plainly while it rides, holds still a moment, then rolls into place (`roll.ts`): each digit that
  changes slides up out of its line as the new one rises in, 24 ms apart, started in the frame of the change, since
  Logprob's `MorphText` paints a change made in an animation frame one frame late. The names under the drawings change
  in place while a run passes them, and morph again once it rests; the depth tint is set on the headline alone, so a
  layer's change restyles only it and not the atlas's bars.

The explorer's one credit is "Labels by Claude Haiku 5.5"; a base model's adds ", written for" its post-trained model,
and its labels are italic wherever they show, as lent (Logprob's `lent`): the unit's faces and the labeller's note, the
rail, both graphs' titles, tips and cards, the search's results and the atlas's tips.
