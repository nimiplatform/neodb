import http from 'node:http';

export interface NeoDbTestCatalogItem {
  readonly uuid: string;
  readonly id: string;
  readonly type: string;
  readonly url: string;
  readonly api_url: string;
  readonly category: 'book' | 'movie' | 'tv' | 'music' | 'game' | 'podcast';
  readonly title: string;
  readonly display_title: string;
  readonly brief: string;
  readonly description: string;
  readonly cover_image_url: string;
  readonly rating: number;
  readonly rating_count: number;
  readonly release_date: string;
  readonly year?: number;
  readonly pub_year?: number;
  readonly author?: readonly string[];
  readonly director?: readonly string[];
  readonly artist?: readonly string[];
  readonly developer?: readonly string[];
  readonly host?: readonly string[];
  readonly genre?: readonly string[];
}

export interface NeoDbTestMark {
  shelf_type: 'wishlist' | 'progress' | 'complete' | 'dropped';
  visibility: 0 | 1 | 2;
  post_id: number | null;
  item: NeoDbTestCatalogItem;
  created_time: string;
  comment_text: string | null;
  rating_grade: number | null;
  tags: string[];
}

export interface NeoDbWireTestServer {
  readonly origin: string;
  readonly accessToken: string;
  readonly username: string;
  readonly requests: Array<{
    readonly method: string;
    readonly url: string;
    readonly authorization: string | undefined;
  }>;
  readonly close: () => Promise<void>;
}

const TINY_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000020101e221bc330000000049454e44ae426082',
  'hex',
);

export async function startNeoDbWireTestServer(): Promise<NeoDbWireTestServer> {
  const accessToken = 'neodb_pat_test_secret_token_987654321';
  const username = 'alice_reader';
  const requests: NeoDbWireTestServer['requests'] = [];

  let origin = '';

  const buildItems = (baseOrigin: string): Map<string, NeoDbTestCatalogItem> => {
    const list: NeoDbTestCatalogItem[] = [
      {
        uuid: 'book-left-hand-01',
        id: `${baseOrigin}/book/book-left-hand-01`,
        type: 'Edition',
        url: '/book/book-left-hand-01',
        api_url: '/book/book-left-hand-01',
        category: 'book',
        title: 'The Left Hand of Darkness',
        display_title: 'The Left Hand of Darkness',
        brief: 'An envoy visits the frozen world of Gethen to invite its nations into the Ekumen.',
        description:
          'An envoy visits the frozen world of Gethen to invite its nations into the Ekumen.',
        cover_image_url: `${baseOrigin}/m/covers/book-left-hand-01.png`,
        rating: 9.1,
        rating_count: 1420,
        release_date: '1969-03-01',
        pub_year: 1969,
        author: ['Ursula K. Le Guin'],
        genre: ['Science Fiction', 'Speculative Fiction'],
      },
      {
        uuid: 'movie-yi-yi-02',
        id: `${baseOrigin}/movie/movie-yi-yi-02`,
        type: 'Movie',
        url: '/movie/movie-yi-yi-02',
        api_url: '/movie/movie-yi-yi-02',
        category: 'movie',
        title: 'Yi Yi',
        display_title: 'Yi Yi',
        brief: 'Three generations of a Taipei family navigate love, work, and quiet epiphanies.',
        description:
          'Three generations of a Taipei family navigate love, work, and quiet epiphanies.',
        cover_image_url: `${baseOrigin}/m/covers/movie-yi-yi-02.png`,
        rating: 9.3,
        rating_count: 2310,
        release_date: '2000-05-14',
        year: 2000,
        director: ['Edward Yang'],
        genre: ['Drama'],
      },
      {
        uuid: 'album-in-rainbows-03',
        id: `${baseOrigin}/album/album-in-rainbows-03`,
        type: 'Album',
        url: '/album/album-in-rainbows-03',
        api_url: '/album/album-in-rainbows-03',
        category: 'music',
        title: 'In Rainbows',
        display_title: 'In Rainbows',
        brief: 'Warm, intimate art-rock album balancing intricate rhythm with luminous melodies.',
        description:
          'Warm, intimate art-rock album balancing intricate rhythm with luminous melodies.',
        cover_image_url: `${baseOrigin}/m/covers/album-in-rainbows-03.png`,
        rating: 9.2,
        rating_count: 1890,
        release_date: '2007-10-10',
        artist: ['Radiohead'],
        genre: ['Art Rock', 'Alternative'],
      },
      {
        uuid: 'game-disco-elysium-04',
        id: `${baseOrigin}/game/game-disco-elysium-04`,
        type: 'Game',
        url: '/game/game-disco-elysium-04',
        api_url: '/game/game-disco-elysium-04',
        category: 'game',
        title: 'Disco Elysium',
        display_title: 'Disco Elysium',
        brief: 'A narrative-driven detective RPG set in the coastal district of Martinaise.',
        description:
          'A narrative-driven detective RPG set in the coastal district of Martinaise.',
        cover_image_url: `${baseOrigin}/m/covers/game-disco-elysium-04.png`,
        rating: 9.4,
        rating_count: 1640,
        release_date: '2019-10-15',
        developer: ['ZA/UM'],
        genre: ['RPG', 'Mystery'],
      },
      {
        uuid: 'podcast-99pi-05',
        id: `${baseOrigin}/podcast/podcast-99pi-05`,
        type: 'Podcast',
        url: '/podcast/podcast-99pi-05',
        api_url: '/podcast/podcast-99pi-05',
        category: 'podcast',
        title: '99% Invisible',
        display_title: '99% Invisible',
        brief: 'Stories about the unnoticed architecture and design shaping our everyday world.',
        description:
          'Stories about the unnoticed architecture and design shaping our everyday world.',
        cover_image_url: `${baseOrigin}/m/covers/podcast-99pi-05.png`,
        rating: 8.9,
        rating_count: 640,
        release_date: '2010-09-03',
        host: ['Roman Mars'],
        genre: ['Design', 'Documentary'],
      },
    ];
    return new Map(list.map((item) => [item.uuid, item]));
  };

  let items = new Map<string, NeoDbTestCatalogItem>();
  const marks = new Map<string, NeoDbTestMark>();

  const requireBearerAuth = (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${accessToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Unauthorized' }));
      return false;
    }
    return true;
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';
    requests.push({
      method,
      url: rawUrl,
      authorization: req.headers.authorization,
    });

    const parsed = new URL(rawUrl, origin);
    const pathname = parsed.pathname;

    // Cover image asset on same origin
    if (method === 'GET' && pathname.startsWith('/m/covers/') && pathname.endsWith('.png')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(TINY_PNG_BYTES);
      return;
    }

    // GET /api/me
    if (method === 'GET' && pathname === '/api/me') {
      if (!requireBearerAuth(req, res)) return;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          username,
          url: `/users/${username}/`,
          display_name: 'Alice Chen',
          avatar: `${origin}/m/covers/book-left-hand-01.png`,
          external_accounts: [
            {
              platform: 'mastodon',
              handle: 'alice@mastodon.example',
              url: 'https://mastodon.example/@alice',
            },
          ],
          roles: [],
        }),
      );
      return;
    }

    // GET /api/me/shelf/{type}
    const shelfMatch = /^\/api\/me\/shelf\/(wishlist|progress|complete|dropped)$/u.exec(pathname);
    if (method === 'GET' && shelfMatch) {
      if (!requireBearerAuth(req, res)) return;
      const shelfType = shelfMatch[1] as NeoDbTestMark['shelf_type'];
      const categoryFilter = parsed.searchParams.get('category');
      const page = Math.max(1, Number.parseInt(parsed.searchParams.get('page') || '1', 10) || 1);
      const pageSize = 2;

      const matched = [...marks.values()].filter(
        (m) =>
          m.shelf_type === shelfType &&
          (!categoryFilter || m.item.category === categoryFilter),
      );
      const count = matched.length;
      const pages = count > 0 ? Math.ceil(count / pageSize) : 0;
      const start = (page - 1) * pageSize;
      const data = matched.slice(start, start + pageSize);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data, pages, count }));
      return;
    }

    // GET / POST / DELETE /api/me/shelf/item/{uuid}
    const markItemMatch = /^\/api\/me\/shelf\/item\/([A-Za-z0-9._-]+)$/u.exec(pathname);
    if (markItemMatch) {
      if (!requireBearerAuth(req, res)) return;
      const uuid = decodeURIComponent(markItemMatch[1]);
      const item = items.get(uuid);
      if (!item) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Item not found' }));
        return;
      }

      if (method === 'GET') {
        const existing = marks.get(uuid);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Mark not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(existing));
        return;
      }

      if (method === 'POST') {
        const body = (await readJsonBody(req)) as {
          shelf_type?: unknown;
          visibility?: unknown;
          rating_grade?: unknown;
          comment_text?: unknown;
          tags?: unknown;
        };
        const shelfType = body.shelf_type;
        if (
          shelfType !== 'wishlist' &&
          shelfType !== 'progress' &&
          shelfType !== 'complete' &&
          shelfType !== 'dropped'
        ) {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Invalid shelf_type' }));
          return;
        }
        const visibility =
          body.visibility === 0 || body.visibility === 1 || body.visibility === 2
            ? body.visibility
            : 0;
        const rawGrade = typeof body.rating_grade === 'number' ? Math.trunc(body.rating_grade) : 0;
        const ratingGrade = rawGrade >= 1 && rawGrade <= 10 ? rawGrade : null;
        const commentText =
          typeof body.comment_text === 'string' && body.comment_text.trim()
            ? body.comment_text.trim()
            : null;
        const tags = Array.isArray(body.tags)
          ? body.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [];

        marks.set(uuid, {
          shelf_type: shelfType,
          visibility,
          post_id: null,
          item,
          created_time: new Date().toISOString(),
          comment_text: commentText,
          rating_grade: ratingGrade,
          tags,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'OK' }));
        return;
      }

      if (method === 'DELETE') {
        marks.delete(uuid);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'OK' }));
        return;
      }
    }

    // GET /api/catalog/search
    if (method === 'GET' && pathname === '/api/catalog/search') {
      const query = (parsed.searchParams.get('query') || '').trim().toLowerCase();
      if (!query) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Invalid query' }));
        return;
      }
      const categoryFilter = parsed.searchParams.get('category');
      const page = Math.max(1, Number.parseInt(parsed.searchParams.get('page') || '1', 10) || 1);
      const pageSize = 20;

      const matched = [...items.values()].filter((it) => {
        if (categoryFilter && it.category !== categoryFilter) {
          return false;
        }
        const haystack = [
          it.title,
          it.brief,
          ...(it.author ?? []),
          ...(it.director ?? []),
          ...(it.artist ?? []),
          ...(it.developer ?? []),
          ...(it.host ?? []),
          ...(it.genre ?? []),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });

      const count = matched.length;
      const pages = count > 0 ? Math.ceil(count / pageSize) : 0;
      const data = matched.slice((page - 1) * pageSize, page * pageSize);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data, pages, count }));
      return;
    }

    // GET /api/{book|movie|tv|album|game|podcast}/{uuid}
    const detailMatch = /^\/api\/(book|movie|tv|album|game|podcast)\/([A-Za-z0-9._-]+)$/u.exec(
      pathname,
    );
    if (method === 'GET' && detailMatch) {
      const routeCategory = detailMatch[1];
      const uuid = decodeURIComponent(detailMatch[2]);
      const item = items.get(uuid);
      if (!item) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Item not found' }));
        return;
      }
      const expectedRoute = item.category === 'music' ? 'album' : item.category;
      if (routeCategory !== expectedRoute) {
        res.writeHead(302, { Location: `/api/${expectedRoute}/${uuid}` });
        res.end(JSON.stringify({ message: 'Item recasted', url: `/api/${expectedRoute}/${uuid}` }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(item));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not found' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;
  origin = `http://127.0.0.1:${port}`;
  items = buildItems(origin);

  // Seed initial marks on the test server's in-memory NeoDB account (strictly test-only!)
  const book = items.get('book-left-hand-01')!;
  const movie = items.get('movie-yi-yi-02')!;
  const album = items.get('album-in-rainbows-03')!;
  const game = items.get('game-disco-elysium-04')!;

  marks.set(book.uuid, {
    shelf_type: 'complete',
    visibility: 0,
    post_id: 101,
    item: book,
    created_time: '2026-08-12T10:00:00Z',
    comment_text: 'Luminous anthropological sci-fi about winter and empathy.',
    rating_grade: 10,
    tags: ['sci-fi', 'classic'],
  });
  marks.set(movie.uuid, {
    shelf_type: 'complete',
    visibility: 0,
    post_id: 102,
    item: movie,
    created_time: '2026-09-04T19:30:00Z',
    comment_text: 'Quietly devastating portrait of modern life in Taipei.',
    rating_grade: 9,
    tags: ['taiwan-cinema', 'family'],
  });
  marks.set(album.uuid, {
    shelf_type: 'progress',
    visibility: 1,
    post_id: null,
    item: album,
    created_time: '2026-10-01T08:15:00Z',
    comment_text: 'Revisiting Weird Fishes / Arpeggi on headphones.',
    rating_grade: 9,
    tags: ['art-rock'],
  });
  marks.set(game.uuid, {
    shelf_type: 'wishlist',
    visibility: 2,
    post_id: null,
    item: game,
    created_time: '2026-11-11T15:00:00Z',
    comment_text: 'Queued for winter holiday playthrough.',
    rating_grade: null,
    tags: ['narrative-rpg'],
  });

  return {
    origin,
    accessToken,
    username,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
