# NeoDB (Nimi Local-First Edition)

_Mark the things you love._

This repository adapts [NeoDB](https://github.com/neodb-social/neodb) into a standalone, local-first Nimi App (`managed-web` + `web`) built with Vite, React, TypeScript, and Tailwind CSS, preserving NeoDB's editorial cultural-catalog and book/film/music/game review club ethos.

## Upstream Attribution & License

- **Upstream repository**: https://github.com/neodb-social/neodb
- **Upstream baseline commit**: `67f3d53` (*Hide the translate button for a post already in the reader's language*)
- **License**: [AGPL-3.0](LICENSE) (preserved verbatim from upstream)
- **Official artwork**: Preserves upstream NeoDB puzzle emblem (`assets/icon.png`, `public/icon.svg`, `public/icon.png`)

## Key Capabilities

- **Multi-Media Cultural Shelf (`ShelfView`)**: Books, Movies, TV Series, Music Albums, Games, and Podcasts with authentic NeoDB shelf states (`Wishlist 想看/想读`, `Progress 在看/在读`, `Complete 看过/读过`, `Dropped 搁置`), 10-point / 0.5–5.0 half-star ratings, brief comments, long-form reviews & reading notes, and custom tags.
- **Curated Lists & Book-Club Collections (`CollectionsView`)**: Build themed cultural shelves with per-collection editorial descriptions and item checklists.
- **Year-in-Culture Analytics (`StatsView`)**: 10-point SVG Rating Distribution Bar Chart, 6-Domain Category Breakdown Donut, Monthly Cultural Activity Timeline, and Portable **JSON / CSV / Markdown** Export & **JSON / CSV** Import.
- **On-Demand AI Cultural Critic (`culture_critic` slot)**: Taste-grounded 3-pick deep-cut recommendations with 1-click **Add Pick to Wishlist**, plus a **Review & Reading-Club Discussion Prompter**.
- **Cross-App Integration (`integration.provide`)**: Read-only `io.github.nimiplatform.neodb.catalog.v1` provider exposing `catalog.list_items` and `catalog.get_stats`.

## Development

```bash
pnpm install
pnpm run sync
pnpm run dev:web        # http://127.0.0.1:4485
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
