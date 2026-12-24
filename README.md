> **Independent Nimi adaptation** of [neodb-social/neodb](https://github.com/neodb-social/neodb)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/neodb/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# NeoDB Companion for Nimi Desktop

Native Electron desktop companion for [NeoDB](https://github.com/neodb-social/neodb) (`https://neodb.social` or any self-hosted NeoDB instance), adapted for [Nimi](https://github.com/nimiplatform/nimi).

## What It Does

- Connects directly to your configured NeoDB instance over the official REST API (`/api/*`) using a Bearer Personal Access Token encrypted via Electron `safeStorage` with serialized atomic `0600` writes under `userData/neodb-companion/` (failing closed to session-only memory with zero plaintext disk persistence when OS encryption is unavailable, automatically purging legacy plaintext tokens, and never exposing the raw token to the renderer).
- Proxies all requests through a strict single-origin main-process proxy (`src-electron/neodb-proxy.ts`) bound to the selected server origin and session `connectionId` that rejects unconfigured origins and cloud metadata/link-local hosts (`403`), strips `Authorization`/`Cookie`/token headers and credential query params on cross-origin redirects, and unconditionally rejects cross-origin `307`/`308` or request-body redirects (`403`, 0 bytes forwarded).
- Supports live NeoDB shelf tabs (`complete`, `progress`, `wishlist`, `dropped`), category filtering (`book`, `movie`, `tv`, `music`, `game`, `podcast`), live catalog search (`GET /api/catalog/search`), full item details (`GET /api/{category}/{uuid}`), and real mark/review write-back (`GET`/`POST`/`DELETE /api/me/shelf/item/{uuid}`).
- Adds an on-demand **Culture Critic Copilot** (`Alt+N`, `critic` AI slot) grounded strictly in live shelf items (never auto-posting reviews without explicit user confirmation) and a live cross-app integration provider (`io.github.nimiplatform.neodb.shelf.v1`).

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:electron
pnpm exec nimi-app check
```

For local interactive development inside Electron:

```bash
pnpm run dev
```

## License

AGPL-3.0-only (preserving upstream NeoDB licensing). See `LICENSE`.
