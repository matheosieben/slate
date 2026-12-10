# Inspiration sync for Slate

## Summary

- Public Pinterest board and profile RSS worked on December 5, 2026, without an account. The sampled board feeds offered 24–25 usable image entries and one malformed entry. The profile feed offered 25.
- Pinterest's board widget returned 50 pins with numeric IDs and image metadata. Use RSS for a public-board pilot and keep the undocumented widget as a separately selectable fallback.
- Try the Pinterest CDN's `736x/` rendition for predictable moodboard quality. The `originals/` path can work with a different extension from the thumbnail.
- Public Cosmos collections expose element IDs, image dimensions and CDN URLs in their HTML. The direct GraphQL probes returned HTTP 403, so direct polling through that endpoint remains unverified.
- Use Cosmos's browser downloads for the first Slate release. The user can import private references through their own signed-in browser. Cosmos lists bulk ZIP export as a Premium feature.
- Are.na's documented v3 API returned public channel contents without a token and is the strongest candidate for a supported, account-free integration.
- Keep downloading and canvas placement independently retryable. The Node process stages local images and the open Slate tab places them through its bridge.

All live checks used shell `curl` on December 5, 2026, with no account, cookies, or authorization header supplied. Example responses below are trimmed. Counts and statuses describe those requests.

## Pinterest

### Public board and profile RSS

Feedly documents both outgoing URL formats. Pinterest's own RSS help page covers importing an external feed into Pinterest. [Feedly's Pinterest feed guide](https://docs.feedly.com/article/359-how-to-follow-add-pinterest-feeds) · [Pinterest's RSS publishing help](https://help.pinterest.com/en/business/article/auto-publish-pins-from-your-rss-feed)

```sh
curl -sSL --max-time 20 -D arch.headers -o arch.body \
  -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://www.pinterest.com/contemporist/architecture.rss
curl -sSL --max-time 20 -D profile.headers -o profile.body \
  -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://www.pinterest.com/contemporist/feed.rss
curl -sSL --max-time 15 -D pin.headers -o pin.body \
  -w '%{http_code} %{content_type} %{size_download}\n' \
  https://www.pinterest.com/boredpanda/animals.rss
curl -sSL --max-time 20 -D de.headers -o de.body \
  -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://de.pinterest.com/boredpanda/animals.rss
```

| Request | HTTP / type | RSS items | Usable image items |
| --- | --- | ---: | ---: |
| `/contemporist/architecture.rss` | 200 `text/xml` | 26 | 25 |
| `/contemporist/feed.rss` | 200 `text/xml` | 25 | 25 |
| `/boredpanda/animals.rss` on `www` | 200 `text/xml` | 26 | 25 |
| `/boredpanda/animals.rss` on `de` | 200 `text/xml` | 26 | 25 |
| `/PellaCDC/city-of-pella-design-manual-ideas.rss` | 200 `text/xml` | 25 | 24 |

Trimmed `animals.rss` item:

```xml
<item>
  <title> </title>
  <link>https://www.pinterest.com/pin/e1_AfqPShzmAL7bA8PLq-yLzjFFdDay2jUKfZS_b92UyOEtA-WwXSXE/</link>
  <description>&lt;a href="https://www.pinterest.com/pin/e1_AfqPShzmAL7bA8PLq-yLzjFFdDay2jUKfZS_b92UyOEtA-WwXSXE/"&gt;&lt;img src="https://i.pinimg.com/236x/cb/91/6b/cb916bf8eb783e24402405054c57ad24.jpg"&gt;&lt;/a&gt; </description>
  <pubDate>Sat, 24 Oct 2026 02:50:17 GMT</pubDate>
  <guid>https://www.pinterest.com/pin/e1_AfqPShzmAL7bA8PLq-yLzjFFdDay2jUKfZS_b92UyOEtA-WwXSXE/</guid>
</item>
```

- Parse XML and then parse the HTML inside `description`. Extract `img[src]` and optional text. All usable sampled images used `i.pinimg.com/236x/`. The profile links used numeric IDs, such as `/pin/215821007147966601/`, and sampled board links generally used opaque `e1_…` tokens. Preserve these as strings. Each sampled board contained an extra item with an empty `img src`, an invalid date and a short token. Skip entries without a usable image before deduplication.
- The Animals feed had blank or whitespace-only titles. The item order also put an October 24 entry before a November 6 entry. Use item identity for incremental sync. Save-to-feed latency and the relationship between `pubDate` and the time a user saved a pin are (unverified). Test with a disposable board owned by the user before promising a delay.
- Default curl and a minimal Mozilla User-Agent both returned 200. RSS responses exposed `Vary: user-agent` and lacked `Cache-Control`, `Age`, `ETag` and `Last-Modified` in the samples. A repeat 38 seconds later carrying `If-Modified-Since` returned 200. The feed's `lastBuildDate` moved from `16:20:29 GMT` to `16:21:07 GMT`, while the 25 usable entries in that sample stayed the same. Treat that field as feed metadata. Shared-cache behavior, rate limits and bot blocking under sustained traffic are (unverified). The observed item count is a rolling window, with a fixed maximum and pagination both (unverified).

```sh
curl -sSL --max-time 20 -A 'Mozilla/5.0' -D bUA.headers -o bUA.body \
  -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://www.pinterest.com/boredpanda/animals.rss
curl -sSL --max-time 20 -H 'If-Modified-Since: Sat, 05 Dec 2026 16:20:29 GMT' \
  -D pcond.headers -o pcond.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://www.pinterest.com/boredpanda/animals.rss
```

### Image sizes

The same CDN path and hash worked at multiple sizes. For this reference the 236-pixel JPEG thumbnail came from an original stored as PNG. Replace only the leading size segment and, for the optional original lookup, try a bounded extension list on this exact CDN host. Validate the downloaded type and dimensions. `736x` followed by the feed URL is a good default.

```sh
base=https://i.pinimg.com
curl -sSL --max-time 20 -D o236.headers -o o236.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' "$base/236x/76/60/de/7660de45c8a1c1cedba474627e2f432f.jpg"
curl -sSL --max-time 20 -D o736.headers -o o736.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' "$base/736x/76/60/de/7660de45c8a1c1cedba474627e2f432f.jpg"
curl -sSL --max-time 20 -D oorig.headers -o oorig.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' "$base/originals/76/60/de/7660de45c8a1c1cedba474627e2f432f.jpg"
curl -sSL --max-time 20 -D pOrigPng.headers -o pOrigPng.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' "$base/originals/76/60/de/7660de45c8a1c1cedba474627e2f432f.png"
file o236.body o736.body pOrigPng.body
```

| CDN path | HTTP / type | File dimensions |
| --- | --- | --- |
| `236x/…jpg` | 200 `image/jpeg` | 236 × 177 |
| `736x/…jpg` | 200 `image/jpeg` | 736 × 552 |
| `originals/…jpg` | 403 `application/xml`, `<Code>AccessDenied</Code>` | — |
| `originals/…png` | 200 `image/png` | 1000 × 750 |

A second RSS image returned 236 × 354 and 736 × 1104 JPEGs, and its same-extension `originals/` request also returned 403. The original Pinterest CDN object may itself be smaller than the creator's source.

### Widget, sections and official API

```sh
curl -sSL --max-time 20 -D widget.headers -o widget.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' \
  https://widgets.pinterest.com/v3/pidgets/boards/boredpanda/animals/pins/
jq '{endpoint_name, code, board: (.data.board|{id,url,pin_count}), images: .data.pins[0].images, count:(.data.pins|length), id: .data.pins[0].id}' widget.body
```

HTTP 200 `application/json`. Trimmed projection:

```json
{
  "endpoint_name": "v3_pidget_get_board_pins",
  "code": 0,
  "board": {
    "id": "150307775002471394",
    "url": "/boredpanda/cute-and-funny-animals/",
    "pin_count": 4088
  },
  "count": 50,
  "id": "150307706317138274",
  "images": {
    "564x": {
      "width": 564,
      "height": 846,
      "url": "https://i.pinimg.com/564x/e9/49/14/e9491496dce6dc68f1242496fc252fb6.jpg"
    }
  }
}
```

`data` contains `board`, `pins` and `user`. Pins also include `description`, an outbound source `link` and `is_video`. The two smaller image entries were keyed `236x` and `237x` and both referenced 236-pixel images in this example. Construct the Pinterest permalink from the numeric ID. Appending `?page_size=2` still returned 50 items, and the response exposed no pagination cursor. Widget freshness, supported parameters and any stability commitment are (unverified).

For a board with sections, Etsy Weddings offered both a board-level RSS feed and a board widget. In the board HTML, `boardsections` listed eight sections, including `real-weddings`. The board RSS image hashes matched previews in multiple sections, with no section field in the RSS items. Treat the board as a mixed window. Both section feed paths failed to produce RSS, and the section widget path returned `404` with `"message":"API method not found."`. A supported section-specific RSS format is (unverified). Pinterest says secret boards are visible to their owner and invitees. Secret feeds are out of scope for anonymous RSS and widgets. A secret-board feed probe is (unverified). [Pinterest sections](https://help.pinterest.com/en/article/create-a-board-section) · [Pinterest private boards](https://help.pinterest.com/en/article/secret-boards)

```sh
curl -sSL --max-time 20 -D sectionBoardRss.headers -o sectionBoardRss.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.pinterest.com/etsy/etsy-weddings.rss
curl -sSL --max-time 20 -D sectionRss.headers -o sectionRss.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.pinterest.com/etsy/etsy-weddings/real-weddings.rss
curl -sSL --max-time 20 -D sectionRss2.headers -o sectionRss2.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.pinterest.com/etsy/etsy-weddings/real-weddings/feed.rss
curl -sSL --max-time 20 -D sectionWidget.headers -o sectionWidget.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://widgets.pinterest.com/v3/pidgets/boards/etsy/etsy-weddings/real-weddings/pins/
```

```text
200 text/xml; charset=utf-8 27302 …/etsy-weddings.rss
200 text/html; charset=utf-8 1356512 …/real-weddings.rss
404 text/html; charset=utf-8 4136 …/real-weddings/feed.rss
404 application/json 97 …/real-weddings/pins/
```

**API v5.** Use `GET /v5/boards`, then `GET /v5/boards/{board_id}/pins`. For one section use `GET /v5/boards/{board_id}/sections/{section_id}/pins`. Public reads use `boards:read` and `pins:read`. Pinterest documents `boards:read_secret` and `pins:read_secret` for authorized secret content. Its setup requires a verified business account, a registered app, a reviewed Trial request, and OAuth 2.0 user consent with a registered redirect and refresh handling. The business account is free and the public documentation lists no per-call API fee. The complete pricing position and this project's approval eligibility are (unverified). Trial lists board and pin reads. Standard needs further review and is intended for broader use. Live Trial access to the owner's boards and secret scopes is (unverified). An anonymous `curl` returned 401 with `{"code":2,"message":"Authentication failed.","status":"failure"}`. [Business account](https://help.pinterest.com/en/business/article/get-a-business-account) · [App setup](https://developers.pinterest.com/docs/getting-started/connect-app/) · [Access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/) · [OAuth and scopes](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/) · [Boards and pins](https://developers.pinterest.com/docs/work-with-organic-content-and-users/create-boards-and-pins/)

```sh
curl -sSL --max-time 20 -D papi.headers -o papi.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://api.pinterest.com/v5/boards
```

### Pasted board URLs

Accept an HTTPS Pinterest host from an explicit list, including `www.pinterest.com` and `de.pinterest.com`. Resolve `pin.it` links with a bounded redirect chain restricted to known Pinterest hosts. Validate a two-component `/<owner>/<board>/` path or its `.rss` equivalent, strip query and fragment, preserve the server's slug and probe `https://www.pinterest.com/<owner>/<board>.rss`. Accept profile-wide `/<owner>/feed.rss` only as an explicit profile source. A `/pin/…` path, a third section component or a login route needs a clear validation message. Avoid matching arbitrary domains containing “pinterest.” The Animals alias also returned valid RSS through the current slug, `cute-and-funny-animals`, and the widget exposed a stable board ID. Keep a Slate source ID stable across renames. [Pinterest sharing](https://help.pinterest.com/en/article/send-pins-boards-and-profiles) · [Published short-link example, p. 39](https://www.cityofpella.com/DocumentCenter/View/188/Architectural-Design-Guidelines?bidId=)

```sh
curl -sSL --max-time 20 -D short1.headers -o short1.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://pin.it/jY4HRTt
curl -sSL --max-time 20 -D pella.headers -o pella.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.pinterest.com/PellaCDC/city-of-pella-design-manual-ideas.rss
```

The public short link returned `308 → 302 → 200` with final path `/PellaCDC/city-of-pella-design-manual-ideas/`. The final query contained invitation and sender parameters, omitted here. The query-free board RSS returned 200 XML.

## Cosmos

### What a signed-out collection page returns

Cosmos now calls clusters “collections” in its Help Center. Public pages use `https://www.cosmos.so/<username>/<slug>`. Three real pages returned 200 HTML with embedded public collection data. [Cosmos basics](https://help.cosmos.so/en/articles/17508467-cosmos-basics) · [Typography](https://www.cosmos.so/arnoldobxl/typography) · [Band posters](https://www.cosmos.so/design/the-best-band-posters) · [Architecture](https://www.cosmos.so/markbraydon91/architecture)

```sh
curl -sSL --max-time 15 -D single.headers -o single.body -w '%{http_code} %{content_type} %{size_download}\n' https://www.cosmos.so/arnoldobxl/typography
curl -sSL --max-time 20 -D c2.headers -o c2.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.cosmos.so/design/the-best-band-posters
curl -sSL --max-time 20 -D c3.headers -o c3.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.cosmos.so/markbraydon91/architecture
```

| Collection | Embedded `clusterConnections.items` | Metadata `count` | `nextPageCursor` |
| --- | ---: | ---: | --- |
| `arnoldobxl/typography` | 4 | 4 | `null` |
| `design/the-best-band-posters` | 32 | 46 | Present |
| `markbraydon91/architecture` | 32 | 3,831 | Present |

The HTML contains Next.js `self.__next_f.push` scripts, plus serialized query state keyed by `clusterConnections`. No `__NEXT_DATA__` tag appeared. JSON-LD's `CollectionPage` describes the collection but had no element list. Decode the matching embedded JSON value using a parser and keep scripts inert. Elements have `id`, `shareUrl`, `createdAt`, `source` and a media object or a list of media objects, with types including still image and video. Trimmed fields from the first band-poster element:

```json
{
  "id": 2107587668,
  "shareUrl": "https://www.cosmos.so/e/2107587668",
  "createdAt": "2026-01-24T17:23:49.338775Z",
  "media": {
    "__typename": "StaticImage",
    "mediaId": "8d612bfd-2b7b-458c-ac99-af7c406eef97",
    "url": "https://cdn.cosmos.so/8d612bfd-2b7b-458c-ac99-af7c406eef97",
    "width": 1080,
    "height": 1671
  }
}
```

The element page itself returned 200 HTML with the same image as `og:image`. The raw CDN URL returned a 1080 × 1671 JPEG, matching the payload. The page's `?format=webp&w=400` rendition returned a 400 × 619 WebP. Prefer the actual media URL, which may omit a file extension. Treat its dimensions as the stored Cosmos image size. Equivalence to the original creator's upload is (unverified). For multi-image elements use the per-media IDs.

```sh
url=https://cdn.cosmos.so/8d612bfd-2b7b-458c-ac99-af7c406eef97
curl -sSL --max-time 20 -D cosmosImg.headers -o cosmosImg.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' "$url"
curl -sSL --max-time 20 -D cos400.headers -o cos400.body -w '%{http_code} %{content_type} %{size_download}\n' "$url?format=webp&w=400"
file cosmosImg.body cos400.body
```

### GraphQL, feeds and private collections

Public collection responses reference `api.cosmos.so` in their content security policy. The third-party `cosmos-mcp` project documents browser GraphQL operations `GetClusterBySlug` and `GetClusterElements`, including cursor pagination, and reports anonymous reads. This Mac received HTTP 403 from both operations with no credentials. An additional request with Cosmos Origin, Referer, and the community client's content negotiation and client-name headers also returned 403. The response was an HTML load-balancer error. Whether the failure comes from authentication, edge policy or another deployment condition is (unverified). A bare `https://api.cosmos.so/` returned 404 and the probes established no REST alternative. The public HTML proves initial-page visibility independently of GraphQL. [Community operation reference](https://github.com/mrmos/cosmos-mcp/tree/main/docs/har-ops) · [Community client](https://github.com/mrmos/cosmos-mcp/blob/main/src/graphql/client.ts)

```sh
curl -sS --max-time 20 -D gqlslug.headers -o gqlslug.body -w '%{http_code} %{content_type} %{size_download}\n' \
  'https://api.cosmos.so/graphql?q=GetClusterBySlug' -H 'Content-Type: application/json' \
  --data-binary '{"operationName":"GetClusterBySlug","variables":{"input":{"ownerUsername":"design","slug":"the-best-band-posters"}},"query":"query GetClusterBySlug($input: ClusterGetInput!) { cluster(input: $input) { id name slug isPrivate numberOfElements } }"}'
curl -sS --max-time 20 -D gqlelem.headers -o gqlelem.body -w '%{http_code} %{content_type} %{size_download}\n' \
  'https://api.cosmos.so/graphql?q=GetClusterElements' -H 'Content-Type: application/json' \
  --data-binary '{"operationName":"GetClusterElements","variables":{"clusterId":752032445,"pageSize":2},"query":"query GetClusterElements($clusterId: ClusterId, $pageSize: Int, $pageCursor: String) { clusterConnections(clusterId: $clusterId, meta: {pageSize: $pageSize, pageCursor: $pageCursor}) { items { element { __typename id shareUrl createdAt ... on MediaElementTile { media { __typename mediaId url width height } } } } meta { nextPageCursor count } } }"}'
```

```text
403 text/html 118
<head><title>403 Forbidden</title></head>
```

No official developer API or published RSS/Atom feed was found (unverified beyond the checked documentation and routes). These common URL variants returned HTTP 200 HTML with title `Content not found`. None of the three working collection pages advertised an RSS or Atom alternate.

```sh
curl -sSL --max-time 20 -D cf.headers -o cf.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.cosmos.so/arnoldobxl/typography.rss
curl -sSL --max-time 20 -D ca.headers -o ca.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.cosmos.so/arnoldobxl/typography/feed
curl -sSL --max-time 20 -D cAtom.headers -o cAtom.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' https://www.cosmos.so/arnoldobxl/typography.atom
```

The collection HTML reported `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` and `x-nextjs-stale-time: 300`. This is a snapshot of HTTP and framework behavior, with save-to-page delay and stable initial-window ordering (unverified). Cosmos says private collections are visible to the owner and invited collaborators. Anonymous private-collection access was (unverified) and is outside this design. Public share links can identify a public reference. For private content, use individual downloads in the owner's browser and import the files into Slate. A dedicated Slate browser action could hand off an explicitly selected image and its source URL, or watch a user-selected download folder. Cosmos's extension saves into Cosmos. Its official bulk ZIP export requires Premium, and an email-out or free programmatic export is (unverified). [Saving, downloads and private collections](https://help.cosmos.so/en/articles/17508514-saving-and-organizing) · [Premium export](https://help.cosmos.so/en/articles/11717954-cosmos-premium) · [Save to Cosmos](https://chromewebstore.google.com/detail/save-to-cosmos/mgjneceglphcpbbfbhjplkpgfapebmdg)

## Are.na

Use `GET https://api.are.na/v3/channels/{id-or-slug}/contents?per=2` for paginated public channel contents. A signed-out request to `are-na` returned 200 with image blocks `18913` and `18910`, and `meta.next_page: 2` and `meta.total_count: 3`. Its headers exposed `Cache-Control: max-age=300, public` and an `ETag`. The separate `graphic-design` request returned 401. Channel visibility controls anonymous access. The official SDK docs recommend a read-only personal access token for permissioned content in a personal script, with OAuth intended for apps acting on other users' behalf. [Are.na developer docs](https://www.are.na/developers/explore) · [Official SDK](https://www.are.na/developers/resources/sdk)

```sh
curl -sSL --max-time 20 -D arena2.headers -o arena2.body -w '%{http_code} %{content_type} %{size_download} %{url_effective}\n' 'https://api.are.na/v3/channels/are-na/contents?per=2'
jq -r '.data[] | [.id,.type] | @tsv' arena2.body
```

```text
200 application/json; charset=utf-8 8982 https://api.are.na/v3/channels/are-na/contents?per=2
18913   Image
18910   Image
```

## Recommendation for Slate

Start with opt-in public Pinterest RSS polling for a low-volume personal board, subject to Pinterest's terms. Offer Cosmos browser-file import first. Its embedded HTML could power a small public-only experiment if permission is clear, with the current 32-element initial window and potential parser breakage explicit. Use Are.na v3 if choosing a provider around supported automation. Consider Pinterest's official API when secret boards, section-level selection or deeper history justify the app review.

Proposed local configuration. The sample URLs identify public collections used for verification.

```yaml
sources:
  - id: pinterest-adler
    type: pinterest
    mode: rss
    url: https://www.pinterest.com/contemporist/architecture/
    board: brand
    frame: Pinterest · Adler
    pollMinutes: 15
  - id: cosmos-typography
    type: cosmos
    mode: manual
    url: https://www.cosmos.so/arnoldobxl/typography
    board: brand
    frame: Cosmos · Typografie
```

1. **Fetch.** Poll enabled sources at startup and every 15 minutes with a small random offset, one run per source at a time. Use real HTTP validators when available. Start with an initial cap of 10 images or an explicit seed-from-now choice. On later polls compare the whole visible window, stage unseen items and warn about a possible gap if the previous window and a full current window have no shared items. Initial window size, offline periods and platform freshness limit delivery guarantees. The poller runs while Slate's local server is up.
2. **Identify.** Persist a local manifest keyed by `sourceId + provider item ID + media slot or media ID`. Use the Pinterest numeric ID where supplied or an opaque permalink token from RSS after stripping the locale host, query and trailing slash. Use the Cosmos element ID plus media ID. Reuse local bytes by SHA-256. If an adapter changes from RSS to the widget, use the common Pinimg path fingerprint to match overlapping entries when practical. The numeric and opaque IDs can describe the same image. Never use titles, post timestamps or size-prefixed CDN URLs as the sole identity.
3. **Download.** Allow known source and CDN hosts, revalidate redirects, check response type, decode image dimensions and bound time, download size and pixel count. Stream to a temporary file and rename into `assets/<board>/` after verification. Persist the original reference link and attribution when available. Start with still images and count unsupported items. Distinguish pending downloads from ready-to-place files so both survive retries.
4. **Place through the bridge.** Queue `{ importKey, sourceId, sourceItemId, board, frame, src, width, height, mimeType, title, sourceUrl, savedAt? }`, where `src` is the served local URL such as `/assets/brand/inspiration-<hash>.jpg`. In this worktree the bridge already supports `add-frame` and `add-image` with `src`, `frame`, display width, optional name and MIME type. The current CLI's `add image` uploads its input, so use the existing bridge directly for staged files. Resolve or create one frame per source, remember its shape ID, preserve image aspect ratios and grow its height as needed. For retry safety add a deterministic shape ID or persistent import key in the browser-side importer and check it before creation. Mark placed after the bridge confirms persistence, or reconcile on the next tab connection. Keep a closed tab's queue pending.
5. **Recover and expose status.** Use timeouts, small download concurrency, backoff for network and 5xx failures, and `Retry-After` for 429. Pause on recurring 401/403, login markup, format changes or moved sources. Report the reason and retain existing references. A proposed `npm run slate -- inspiration sync --source pinterest-adler --board brand --json` triggers the same job as the timer and returns fetched, skipped, queued, placed and failed counts plus the last error. `--dry-run` can validate a source and list candidates without staging or placement. The existing bridge status route can report whether the destination tab is connected.

Keep files local, retain their source links and obtain permission before sharing or publishing third-party art. Public visibility and personal use alone do not grant rights to the images or permission to automate access. Pinterest restricts unauthorized automated access. Cosmos's terms restrict automated downloading and access outside the permitted tools. Keep unsupported polling disabled where permission is unclear and use the browser download or authorized API in those cases. [Pinterest Terms](https://policy.pinterest.com/en/terms-of-service) · [Pinterest Developer Terms](https://developers.pinterest.com/terms/) · [Cosmos Terms](https://help.cosmos.so/en/articles/18183886-terms-of-service)

## Sources

- Pinterest feed discovery and comparison of outgoing formats. [Feedly](https://docs.feedly.com/article/359-how-to-follow-add-pinterest-feeds) · [Bright Data's observed feed and CDN formats](https://brightdata.com/blog/web-data/how-to-scrape-pinterest) · [Pinterest's inbound RSS help](https://help.pinterest.com/en/business/article/auto-publish-pins-from-your-rss-feed)
- Pinterest developer registration, access, authentication and limits. [Connect app](https://developers.pinterest.com/docs/getting-started/connect-app/) · [Access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/) · [Scopes and OAuth](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/) · [API v5 rate limits](https://developers.pinterest.com/docs/reference/rate-limits/)
- Cosmos product guidance and website data. [Help Center](https://help.cosmos.so/en/articles/17508467-cosmos-basics) · [Downloads and privacy](https://help.cosmos.so/en/articles/17508514-saving-and-organizing) · [Premium export](https://help.cosmos.so/en/articles/11717954-cosmos-premium) · [Cosmos community GraphQL documentation](https://github.com/mrmos/cosmos-mcp/tree/main/docs/har-ops)
- Are.na official API reference and live sample. [API explorer](https://www.are.na/developers/explore) · [API v3 OpenAPI](https://api.are.na/v3/openapi.json) · [Public example JSON](https://api.are.na/v3/channels/are-na/contents?per=2)
- Slate worktree files consulted for the proposed importer. [README](../../README.md) · [Bridge commands](../../src/bridge/commands.ts) · [CLI](../../bin/slate.mjs)

