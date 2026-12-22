# NeoDB — Cultural Catalog Companion

NeoDB is a native desktop **Cultural Catalog Companion** connecting directly to [`https://neodb.social`](https://neodb.social) or your own self-hosted [NeoDB](https://github.com/neodb-social/neodb) instance over the official NeoDB REST API (`/api/*`) with Bearer Personal Access Token authentication.

Browse your real NeoDB shelves (**Complete**, **In Progress**, **Wishlist**, **Dropped**) across **Books**, **Movies**, **TV Series**, **Music**, **Games**, and **Podcasts**, search the live catalog, inspect full item details, save ratings, comments, tags, and visibility directly back to your NeoDB account, invoke the on-demand **Culture Critic Copilot** (`Alt+N`), and expose live read-only shelf operations to other Nimi apps.

This app is a **real companion client** — it does **not** bundle a Django, PostgreSQL, Redis, or Typesense server, and it includes no fake local catalog or seeded demo shelf.

## First Steps

1. **Create a NeoDB Personal Access Token** — Sign in to `https://neodb.social` (or your self-hosted NeoDB instance), open `/developer/` (Developer Console) or **Settings → Authorized Apps**, and generate a Bearer access token with **`read`** and **`write`** scopes.
2. **Connect your NeoDB instance** — Launch NeoDB in Nimi, enter your instance URL (such as `https://neodb.social` or your self-hosted NeoDB URL) and Personal Access Token, click **Test Connection** to verify `GET /api/me`, then click **Connect**.
3. **Browse your live shelves and search the catalog** — Switch across **Complete**, **In Progress**, **Wishlist**, and **Dropped** tabs, filter by category (**All**, **Book**, **Movie**, **TV**, **Music**, **Game**, **Podcast**), or switch to **Catalog Search** to search your instance's live catalog (`GET /api/catalog/search`).
4. **Inspect items and save real marks & reviews** — Click any shelf entry or search result to load live item details (`GET /api/{category}/{uuid}`) and your current shelf mark (`GET /api/me/shelf/item/{uuid}`). Update shelf state, 0–10 rating, review/comment text, tags, and visibility (`Public`, `Followers Only`, or `Private`), then click **Save Mark** (`POST /api/me/shelf/item/{uuid}`).
5. **Switch instances or disconnect anytime** — Use **Switch Instance** or **Disconnect** in the header to clear your saved token and proxy allowlist from this PC.

## Culture Critic Copilot (Nimi Runtime)

Press **`Alt+N`** or click **Culture Critic** in the header whenever you want on-demand curation powered by your connected Nimi Runtime (`critic` text generation slot):

- **Taste Profile** — Synthesizes themes, favorite genres/creators, and rating tendencies grounded strictly in your loaded NeoDB shelf items and scores.
- **Next Picks** — Ranks what to read, watch, listen to, or play next from your real **Wishlist** and **In Progress** items based on your highest-rated **Complete** works.
- **Draft Review** — Helps turn rough impressions for any real item on your shelf or item detail modal into a concise NeoDB comment draft. Drafts are **never auto-posted** — you can copy the text into the Mark Editor, edit freely, choose your visibility, and explicitly click **Save Mark** yourself.

Connecting to your NeoDB instance, browsing shelves, searching the catalog, and saving marks all work directly without Nimi sign-in. Connecting Nimi Runtime is only prompted on demand when you run Culture Critic Copilot or enable cross-app shelf integration.

## Cross-App Shelf Integration

When connected to Nimi Runtime, NeoDB registers the read-only integration `io.github.nimiplatform.neodb.shelf.v1` backed live by your connected NeoDB instance:

- `shelf.list_items`: lists real marks from `GET /api/me/shelf/{type}` filtered by shelf state (`wishlist`, `progress`, `complete`, `dropped`), optional category (`book`, `movie`, `tv`, `music`, `game`, `podcast`), page, and limit.
- `shelf.search_catalog`: searches your connected NeoDB instance live via `GET /api/catalog/search` by query string and optional category.

Both operations fail closed when no NeoDB instance is connected or when invalid inputs are supplied, and they never expose your Bearer access token.

## Data Handling & Security

- **Scoped Main-Process Proxy** — All NeoDB API requests flow through a main-process proxy restricted strictly to your configured NeoDB instance origin and active session `connectionId` (`403` for unconfigured hosts, cloud metadata endpoints, link-local addresses, path traversal, or foreign origins; `409` for stale sessions after switching servers or disconnecting). The main process injects `Authorization: Bearer <token>` strictly for your configured origin (never forwarding renderer-supplied credentials), strips `Authorization`, `Cookie`, token headers, and credential query parameters on bodyless cross-origin redirects, and unconditionally fails closed (`403`, 0 bytes forwarded) on cross-origin `307`/`308` or request-body redirects.
- **Local Credential Storage on This PC** — Your instance URL, verified user summary, proxy allowlist, and Bearer token are managed only inside the Nimi Host profile under `userData/neodb-companion/` (`connection.json` and `proxy-allowlist.json`) using serialized atomic `0600` writes. Your Bearer token is encrypted with OS `safeStorage` and is **never** written in plaintext to disk or `localStorage`; if OS encryption is unavailable, the token stays in session-only memory and only non-sensitive server metadata is written. Any legacy plaintext token found on disk is automatically purged. The raw token is never returned to the renderer UI, and disconnecting or switching instances clears the allowlist and renderer state immediately.
- **Public & Fediverse Sharing Controls** — Marks and comments saved via `POST /api/me/shelf/item/{uuid}` obey the visibility you explicitly select (`Public`, `Followers Only`, or `Private`) on your connected NeoDB instance.
- **Zero Publisher Telemetry** — This companion communicates only with your configured NeoDB instance and collects no analytics, ads, or crash telemetry.

## Limitations

- Requires an existing account and Personal Access Token on `https://neodb.social` or a reachable self-hosted NeoDB instance; this app does not run a local NeoDB backend.
- Creating a Personal Access Token, managing OAuth applications, importing bulk archives, and account administration are performed in your NeoDB instance's web interface.
- Cover images are loaded only through the scoped proxy when served from your configured NeoDB origin; items without a same-origin cover display a clean typographic monogram card.
- **Culture Critic Copilot** requires a text-generation model configured for the `critic` slot in Nimi Runtime.

## Help & Upstream Project

- NeoDB Nimi companion issues & support: https://github.com/nimiplatform/neodb/issues
- Upstream NeoDB project (AGPL-3.0 License): https://github.com/neodb-social/neodb
- Official NeoDB flagship instance & API docs: https://neodb.social/developer/
