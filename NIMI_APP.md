# NeoDB — Mark the Things You Love

NeoDB is a local-first personal cultural catalog and review journal for **Books, Movies, TV Series, Music Albums, Games, and Podcasts**. Organize your shelf with authentic NeoDB states (**Wishlist**, **In Progress**, **Complete**, **Dropped**), rate works on the 10-point half-star scale (0.5 to 5.0 stars), write brief impressions or long-form reading notes, curate themed book-club collections, inspect Year-in-Culture charts, and consult an optional **AI Cultural Critic** on demand.

## First Steps

1. **Browse your personal cultural shelf immediately** — NeoDB opens with 14 curated starter works spanning literature, cinema, television, albums, indie games, and podcasts. No sign-in or server setup is required to mark, rate, tag, review, or organize your collection.
2. **Filter by cultural domain, shelf state, or tags** — Switch across **Books**, **Movies**, **TV Series**, **Music Albums**, **Games**, and **Podcasts**, filter by **Wishlist 想看/想读**, **Progress 在看/在读**, **Complete 看过/读过**, or **Dropped 搁置**, or click any custom tag pill to focus your view.
3. **Log a mark, star rating, and reading notes** — Click **Mark New Work** or select any cover card to update its shelf state, pick a 0.5–5.0 star rating (1–10 NeoDB scale), add tags, jot down a brief comment, or write a long-form review and reading notes.
4. **Curate Book-Club Collections & inspect Year-in-Culture Analytics** — Open **Collections** to assemble themed reading lists and film series with curator notes, or switch to **Year in Culture** to view your 10-point Rating Distribution, Category Breakdown Donut, and Monthly Cultural Activity Timeline.
5. **Export and import your archive** — Export your entire catalog at any time as lossless **JSON**, spreadsheet-friendly **CSV**, or a formatted **Markdown** cultural journal, and import JSON or CSV files back into your local shelf.

## Optional AI Cultural Critic (Nimi Runtime)

Open **AI Cultural Critic** from the header whenever you want on-demand curation powered by your connected Nimi PC (`culture_critic` text generation slot):

- **Taste-Grounded Recommendations & Quick Log** — Analyzes your highest-rated Books, Movies, TV Series, Albums, Games, and Podcasts to recommend 3 tailored deep-cut works with spoiler-free pitches and a **1-click Add Pick to Wishlist** button.
- **Review & Reading-Club Discussion Prompter** — Turns rough bullet impressions for any catalog work into either a polished NeoDB review or thoughtful book-club / film-club discussion questions that you can save directly to the entry's review notes.

If Nimi is not connected or the `culture_critic` slot is not yet configured, invoking an AI action opens Nimi Center to guide setup while keeping your local catalog, reviews, and collections untouched.

## Cross-App Catalog Integration

When connected to Nimi Runtime, NeoDB passively exposes a read-only local integration (`io.github.nimiplatform.neodb.catalog.v1`) with operations `catalog.list_items` and `catalog.get_stats` so other approved Nimi Apps can read your filtered cultural shelf or summary statistics.

## Data & Privacy

- All catalog entries, shelf states, star ratings, tags, long-form reviews, and curated collections are stored locally in your browser's `localStorage` on this device.
- Export portable **JSON**, **CSV**, or **Markdown** archives from **Year in Culture** or the shelf toolbar at any time.
- Only the top-rated catalog summary or the specific work and rough bullet notes you explicitly submit inside **AI Cultural Critic** are sent to your configured Nimi Runtime model.

## Limitations

- This standalone local-first edition runs completely in the browser without requiring Python, Django, PostgreSQL, Redis, Docker, or Fediverse/ActivityPub federation servers; works are added manually, imported from JSON/CSV, or logged in one click from AI Cultural Critic picks.
- Cover artwork is rendered locally as crisp editorial SVG posters tailored to each cultural domain with zero external image hotlinks.

## Help & Upstream Project

- NeoDB Nimi adaptation & issue tracker: https://github.com/nimiplatform/neodb/issues
- Upstream NeoDB project (AGPL-3.0): https://github.com/neodb-social/neodb
- NeoDB official website & community: https://neodb.net
