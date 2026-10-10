# Clip Clash

![Clip Clash home page: "Funniest clip wins." beside a cartoon TV showing an A vs B match-up](docs/screenshots/home.png)

**The 30-second comedy knockout.** Get dealt ten tiny videos, back your funniest, and let the room crown a champion. Channel surf short comedy solo or with friends as a warm-up.

**Play it:** https://channel-30.pages.dev · **Created by** [Harry Chapman](https://github.com/HazzJC)

| Theatre mode with the rating strip                              | Hall of Fame                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ![A clip playing in theatre mode](docs/screenshots/theatre.png) | ![Hall of Fame cards for each clip length](docs/screenshots/hall-of-fame.png) |

Formerly Channel 30; deployed resources (Pages project, Worker, D1, Apps Script collector) keep their `channel-30` names. Static React/TypeScript frontend, Cloudflare Workers + SQLite Durable Objects + D1 backend, Google Apps Script metadata collector. No Sites dependency. `docs/screenshots/social-preview.png` is sized for GitHub's social preview (Settings → General → Social preview).

## Deployment

Frontend: https://channel-30.pages.dev

API: https://channel-30-api.harryjameschapman.workers.dev

Google project: `Chathistoryanalysis` (`gen-lang-client-0202952689`). Collector: [Channel 30 Collector](https://script.google.com/home/projects/1YOCc0Nef0fEPlPmvbN_6JdwbJZpcfI6yNVhUEA_3zvVjUklFKzInMwUU/edit). Worker secrets and Script Properties are managed outside Git. D1 production configuration is recorded in `wrangler.jsonc`.

The collector is authorized. From the gap-targeted update (9 October 2026) its `collectVideos` trigger runs every three hours and follows a work plan from the Worker that aims at the clip lengths furthest below target (see [Discovery sources](docs/discovery-sources.md)). The first successful run on 6 October 2026 inspected 306 candidate IDs in 33 seconds. By 9 October the English/unknown pool held 909 clips but was thin at 1–4s and 24–30s; the target is 80 clips at every length. Accepted/refreshed counts are metadata writes, not necessarily new unique videos. The capacity check prevents unavailable random-hand games.

Administration is restricted to the owner's email through Cloudflare Access. The Admin screen shows clips per length against the target, a catalogue browser for one-click or bulk removal (with reasons) and restoring automatically retired clips, and a sources table to retire or reactivate any source. [Sign in](https://channel-30-api.harryjameschapman.workers.dev/api/admin), then open the frontend Admin screen. Cloudflare Pages was deployed directly; GitHub Actions currently runs verification and provides an optional GitHub Pages deployment workflow.

## Free-tier billing safeguards

Account settings were audited on 6 October 2026:

| Service                                        | Verified setting                                                                                   | What happens at the limit                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Cloudflare Workers, D1, SQLite Durable Objects | Workers Free subscription, no Workers Paid subscription                                            | Free-tier operations fail or pause until quota resets; usage does not automatically become paid |
| Cloudflare Pages                               | Static frontend, no Pages Functions or purchased add-ons                                           | Static asset requests are free; build/deployment limits restrict new builds                     |
| Cloudflare Access                              | Teams Free Base                                                                                    | Uses the existing free seat allowance; no paid Access subscription was created                  |
| Google Cloud project                           | Billing disabled for `gen-lang-client-0202952689`, with owner approval                             | No linked billing account for new paid activity in this project                                 |
| YouTube / Apps Script                          | Consumer Apps Script account, official quota-limited YouTube API; Worker key restricted to YouTube | Quota exhaustion rejects calls or stops execution                                               |
| GitHub                                         | GitHub Free; account Actions budget **$0**, **Stop usage: Yes**                                    | Included usage can run; paid overage usage is blocked                                           |

The collector's daily limits are 20 searches and 2,000 general reads, with a four-minute target per run and a 10,000-video expansion cap. The Google console showed project allocations of 100 searches/day and 10,000 general quota units/day. These collection budgets preserve capacity; the provider's free plan and disabled billing are the actual billing protection. A billing alert alone would not provide a spending cap.

After disabling Google billing, the collector completed successfully in 38 seconds, inspecting 354 candidates and recording 217 accepted/refreshed metadata writes. A separate lookup using the Worker's YouTube-restricted API key returned HTTP 200. The console now explicitly reports “This project has no billing account”.

CI uses standard Ubuntu runners, a ten-minute timeout, and cancellation of superseded verification runs. The optional Pages workflow limits build/deployment time and retains its deployment artifact for one day. GitHub's gross usage display can show a dollar amount that is fully offset by included-usage discounts; that is not an amount owed.

**9 October 2026 review (gap-targeted collector).** Every service still sits on a free tier that stops rather than bills. The Google project was re-checked in the console ("This project has no billing account"). No paid Cloudflare product is used. The main risk was a free-tier _limit_, not a charge: the import query re-counted the whole catalogue for every saved clip (~1,750 D1 rows each, 4.2M of 4.3M rows read in the previous week), which at the new pace would have passed D1's free 5M rows/day and failed the app's reads for the rest of the day. The count now happens once per batch via the highest rowid. Measured on production afterwards: a 25-page catch-up run (611 saves) read ~15,500 rows and wrote ~3,000; Worker CPU stayed at 1–4 ms per collector request (free limit 10 ms). Expected daily use at eight three-hourly runs: well under 1% of Worker requests (100k/day), roughly 2–5% of D1 reads (5M/day), under 25% of D1 writes (100k/day), about 250 of the collector's 2,000 YouTube reads and 8 searches (800 of 10,000 API units), and about 20 minutes of the 90-minute Apps Script trigger allowance.

Keep Workers on Free, Google project billing disabled, and the Actions budget at $0 with Stop usage enabled. Upgrading plans, re-linking Google billing, raising budgets, or adding paid services would require a new billing review. This audit covers Clip Clash's services; it does not cancel unrelated subscriptions, other Google projects, domain renewals, or charges incurred before billing was disabled.

References: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 free-limit enforcement](https://developers.cloudflare.com/d1/platform/pricing/#frequently-asked-questions), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Pages static asset pricing](https://developers.cloudflare.com/pages/functions/pricing/#static-asset-requests), [Apps Script quota stops](https://developers.google.com/apps-script/guides/services/quotas), [Google project billing](https://cloud.google.com/billing/docs/how-to/modify-project#disable_billing_for_a_project), [GitHub budget enforcement](https://docs.github.com/en/billing/how-tos/set-up-budgets).

## Run locally

Node 24 or later is recommended.

```sh
npm install
npm run setup:local
npm run db:local
npm run dev
```

Open `http://127.0.0.1:5173`. The API runs on port 8787. Local setup writes ignored random credentials and enables 180 clearly labelled **simulated clips**. These are not actual YouTube discoveries and cannot be used to assess provider playback reliability. Use separate browsers/browser profiles to test different guest identities; tabs in one profile deliberately share an identity.

`npm test` runs 97 game, player, eligibility, discovery preference, collection planner and quality-gate, and collector tests. `npm run smoke` tests the running local backend, the gap-targeted collection pipeline (plan, trial source, popularity gate, promotion, source retirement, admin browsing and bulk removal), a two-person tournament, a full 16-player private deal, replaceable ratings, signed imports, catalogue-ID filtering, preference filtering, and persistence. `npm run build` type-checks and generates `dist/`. `npm run deploy:api` checks production configuration before deploying.

## Product rules

The interface is Saturday-morning cartoon TV: thick ink outlines, hard offset shadows, a sunny butter/tangerine/teal/grape palette, Titan One headings with Fredoka body text, a "Bonk!" logo (two TV mascots headbutting over an arched wordmark, with a once-per-session animated intro on the home page), and a chunky illustrated CRT set around every player (antenna, knobs, speaker grille, a dial that turns with playback). The tournament is the home page; channel surfing is the warm-up. In a surf room the TV's side panel carries NEXT (host), SKIP (vote to skip, shown when more than one person is watching) and THEATRE. While a clip is on screen the room header shrinks to one line and the TV grows as large as fits entirely inside the window, feet included. The page never scrolls by itself: the countdown, the rating faces and the tournament ballot appear as overlays on the picture, room notices and errors float as toasts at the bottom of the window, and nothing above the TV changes height between phases. The five rating faces are little TV mascots, cousins of the two in the logo, drawn as SVG rather than system emoji: a grey unimpressed set (Not funny), teal polite smile, yellow grin, orange big laugh and a tilted pink one crying with laughter (Hilarious). After you rate, the faces fold into a small badge in the corner of the screen, which you can tap to change your rating. Theatre mode (the one time the page scrolls, because you asked) dims the page and drops the antenna and feet so the TV takes nearly the whole window (Esc exits; the choice is remembered per browser). Cartoon sound effects (button clicks, channel static, countdown beeps, GO, rating ding, ballot whoosh, champion fanfare, and a whoosh–bonk–boing for the intro) are synthesised with Web Audio, so there are no audio files. A speaker button in the header mutes them, remembered per browser. Browsers keep audio locked until the first tap or key press, so the intro only has sound when the browser allows it, typically for returning visitors. An About page credits the creator and is linked from the footer. Page entrances, dealt hands, channel-change shakes, countdown bursts, VS face-offs and champion confetti use lively CSS motion; the reduced-motion preference disables animations and transitions. Decorative effects stay outside the official YouTube player. Desktop and 390px layouts, the home, surf, Hall of Fame and setup screens, and a full two-player tournament (lobby, private hand, countdown, playback, voting, champion) plus solo rating were checked in a headless browser after the redesign. These checks use simulated clips for room transitions; real provider previews are checked separately on the deployed frontend.

- Whole videos from 1 through 30 seconds. Room setup and the lobby use a two-handled seconds slider with presets (5s or less, 5–10s, 10–15s, 15–30s, any length). Handles on the same number mean one exact rounded length; otherwise the range uses the unrounded reported duration.
- Browse alone or together. The host holds the remote and can change channel at any point, including mid-clip; skipping retires the old round, so late progress for it is ignored. Ratings unlock at the voting threshold.
- Watching together: the YouTube player switches itself on once the tab has had a tap or click, each viewer reports ready as their player loads, and the countdown starts automatically once every viewer is ready, with no host click. If a browser blocks sound, the clip plays muted with a "Tap for sound" chip so nobody falls behind. Each client measures the server clock with timestamped pings and keeps the fastest round trip, so countdowns line up closely across viewers. Late or throttled viewers jump to the room's current moment. A drifting viewer is quietly caught up up to three times per clip before a "Resync to room" button appears. People who join while a clip loads watch it with everyone, and a viewer disconnected for 10 seconds stops holding up the room.
- Vote to skip: anyone watching can press SKIP; when more than half of the connected viewers have voted, the room changes channel using the host's last length choice. Pressing SKIP again takes the vote back. Tournament clips can't be skipped. One current 1–5 rating per guest/video, with separate room results. Public ranking uses `(sum + 30) / (count + 10)` and requires ten guest identities across three sessions for established status.
- New arrivals lists the newest discoverable English/unknown-language clips (newest first, 30 at a time, via an index on `added_at`). Anyone can watch one to its viewing threshold and rate it with the faces, or report it. These solo ratings count toward the public ranking like room ratings; one guest has one replaceable rating per clip, and a day's solo ratings share one session so they can't inflate the three-session requirement. When the owner has signed in to Admin in that browser, the page also shows Keep (marks the clip as reviewed, with a "hide kept" filter) and Remove with reason chips (the same permanent block list as Admin).
- Random-hand games deal ten private candidates per player, without overlap. A full room needs 160 eligible videos. Capacity shortages require broader rules, fewer players, or the favourite-link format.
- Favourite nominations reserve a video on first confirmation. Changed picks release the reservation. Preparation has no forced deadline; the host can move unready players to spectators.
- Sequential A/B playback, anonymous voting, byes, one tied revote, then an announced random draw. Viewing both clips gates ballots. Zero votes and playback failures pause for recovery.
- Guests reconnect, late arrivals spectate, and a disconnected host transfers after 30 seconds. Rooms expire after 24 hours of inactivity. Completed results remain for 30 days.

## Deploy the Cloudflare backend

1. Sign in with `npx wrangler login` and create a free D1 database: `npx wrangler d1 create channel-30`.
2. Put the returned database ID in `wrangler.jsonc`. Set `ALLOWED_ORIGINS` to the frontend HTTPS origin(s), comma separated. Leave `DEV_DEMO` at `false`.
3. Configure Worker secrets using `npx wrangler secret put NAME`: `GUEST_SECRET`, `COLLECTOR_SECRET`, and `YOUTUBE_API_KEY`. Generate independent strong secrets. Never commit `.dev.vars` or keys.
4. Run `npm run db:remote`, then `npm run deploy:api`. Free SQLite Durable Objects are used; no paid plan is required by this configuration.
5. Protect `/api/admin*` with a Cloudflare Access application. Set `ACCESS_TEAM_DOMAIN` to `your-team.cloudflareaccess.com` and `ACCESS_AUD` to its audience tag. The Worker verifies the signature, issuer, audience, and expiry, including direct requests to the Worker origin. Admin routes fail closed without Access configuration; localhost simulation is the sole development exception. Visit the backend `/api/admin` URL to sign in before using the administration screen. Configure Access CORS for the frontend origin and credentials. For browsers blocking third-party cookies, use frontend and backend custom domains under the same site (for example `play.example.com` and `api.example.com`).
6. Optionally enable Turnstile: set Worker `TURNSTILE_SECRET` and frontend `VITE_TURNSTILE_SITE_KEY`. Guest creation and submissions then require a challenge. IP/guest/action limits always apply.

The scheduled Cloudflare maintenance job expires stale imported metadata and prunes retained records. It **does not search YouTube**. Configure free-tier usage monitoring, leave paid overages disabled, and measure Worker CPU with real import batches. Initial imports are bounded to ten records/32 KiB. If measured CPU exceeds the tier limit, lower collector import size.

## Deploy the static frontend

Set `VITE_API_BASE` to your HTTPS Worker origin. Never put API secrets in `VITE_*` variables.

**Cloudflare Pages:** connect this GitHub repository; build command `npm run build`, output directory `dist`, Node version 24. Set `VITE_API_BASE` in Pages environment variables. Alternatively build locally and run `npm run deploy:pages` with your Pages project name.

**GitHub Pages:** set repository variable `VITE_API_BASE`, enable Pages with GitHub Actions as source, then manually run the Deploy GitHub Pages workflow. It builds assets under the repository base path and uses hash routes. Private-repository Pages availability depends on your GitHub plan; Cloudflare Pages works without changing this repository’s visibility. The worker remains on Cloudflare in either case. Test invite URLs after deploying.

## Install the automatic collector

1. Create a standalone Google Apps Script project. Copy `collector/Collector.gs` into it and use `collector/appsscript.json` as the manifest (enable manifest visibility in settings).
2. Enable the advanced **YouTube Data API v3** service and the API in the linked Google Cloud project. A standard project makes quotas easier to inspect. Collector and live-submission credentials should belong to the same quota-managed application.
3. In Script Properties, set `API_BASE` to the HTTPS Worker origin and `COLLECTOR_SECRET` to the same secret stored in the Worker. Sources live in the Worker’s D1 registry (migration `0004_source_registry.sql` seeds the four community playlists and four approved creators), so no source list is configured in Apps Script. `configureCommunityDiscovery` now only prepares the manual review tool.
4. Run `collectVideos` once, authorize the read-only YouTube service/external requests, and verify the Admin screen. Run `installCollector` to install the three-hour trigger, then run `collectForGaps` two or three times to close the biggest gaps quickly.

The script runs on Google’s servers, not your Cloudflare request path. Each run refreshes up to 250 existing IDs (clips without popularity stats first, which backfills them), asks the Worker for a plan, reads the planned pages (up to 12; `collectForGaps` up to 25), reports each page’s inspected/eligible/accepted counts once its imports are acknowledged, and imports in batches of five (the endpoint accepts at most ten). Popularity (views, likes) and channel come from the same `videos.list` call at no extra quota. A four-minute target gives headroom below the six-minute execution limit; eight three-hour runs stay well inside Apps Script’s 90-minute daily trigger allowance for consumer accounts. Daily budgets remain 20 searches and 2,000 general reads; a typical day uses about 250 reads and 8 searches.

The primary collections are:

| Collection                                            | Source                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Instant Regret Clicking this Playlist — EpicDonutDude | [Playlist](https://www.youtube.com/playlist?list=PLv3TTBr1W_9tppikBxAE_G6qjWdBljBHJ) |
| Instant Regret Clicking this Playlist (Memes)         | [Playlist](https://www.youtube.com/playlist?list=PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm) |
| Ancient Memes and internet classics                   | [Playlist](https://www.youtube.com/playlist?list=PLfINogWdDN60ooq4cglyFNzya34TkJaJQ) |
| ancient memes                                         | [Playlist](https://www.youtube.com/playlist?list=PLHEBsC_NxJ_R3KnXJa4BfF7NEbnNvW_jg) |

[YouTube Haiku](https://www.reddit.com/r/youtubehaiku/) supplies the style reference: short, surprising, low-context internet oddities. It is not scraped by the production collector. The official YouTube playlist API supplies links and metadata. Large collections are traversed incrementally using saved page tokens; an initial seed does not mean every playlist entry has been inspected.

Each run makes at most **one playlist search**, with a query the Worker picks for the length band furthest behind (short, mid or long). Found playlists, and the uploads of creators who already have two or more curated clips, join the registry **on probation** (at most 40 at once). Probation clips must clear a popularity floor calibrated daily from the 10th percentile of trusted seed clips. A trial source is promoted after 50+ candidates with at least 15% accepted, and retired after three pages under 5%. Seeds are never auto-retired for low yield. Searches run after harvesting; a search budget or provider error leaves acknowledged imports intact, and a vanished playlist is retired so it cannot strand the plan.

Eligible discoveries are accepted **automatically**, with no editorial queue; the Admin screen is the curation safety net. Reported complete-video duration must be 1–30 seconds, before rounding. The collector filters longer and otherwise ineligible discoveries **before importing** them, and the Worker independently checks public status, embedding, live/known age restrictions, known Made for Kids status, blocked IDs and (for non-seed sources) the popularity floor. Refreshes still transmit changed or missing metadata so previously accepted videos can become inactive. Source membership supplies the taste preference: a curated clip such as “car doggo” is not excluded just because its title mentions an animal. Guest links still require technical eligibility. Neither source membership nor metadata verifies humour or spoken language; unknown language remains unknown. Once rated enough, clips scoring 2.4 or less (8+ ratings, 3+ sessions) and sources averaging 2.3 or less (30+ ratings) retire automatically, reversibly. Reports and administrator removal continue to block re-ingestion. No media download, transcription, headless-browser scraping or AI moderation is used.

The collector saves the exact pending payload before uploading, retries it with the same batch ID after failure, and advances each playlist page token only after its imports and progress report are acknowledged. Overlapping runs are locked out. A failed later page cannot undo earlier acknowledged progress. Source provenance is recorded as `playlist:haiku-v1:<playlistId>`; the first discoverable source to find a clip keeps it.

For a small manual taste check, run `collectReviewVideos` in Apps Script. It deduplicates against the live catalogue, visits at most five primary playlist pages, and imports at most thirty new English/unknown-language eligible clips in the existing five-record batches. The same locks, daily quotas, execution deadline and catalogue cap apply; it does not install a new trigger. Partially collected pages remain for scheduled harvesting. The health checkpoint includes the selected IDs. The one-off 7 October review batch page has been replaced by [New arrivals](https://channel-30.pages.dev/#new) (the old `#review` link redirects there).

Migration `0003_community_playlist_feed.sql` retires the previous broad/artist feed via `discovery_enabled=0`, preserving its records and ratings and retaining guest submissions. Refreshes and delayed legacy imports cannot erase current curated provenance or revive retired entries. A retired video can return when found in a current playlist or explicitly submitted by a guest. For an existing production catalogue, import the new seed before applying this migration to avoid an empty feed.

Playback polls the actual player position rather than relying on YouTube's end event. Voting qualifies at `duration - max(2s, 10% of duration)`; clips <=2s play in full. A 10s clip qualifies at 8s and a 30s clip at 27s. The server enforces the same threshold against the shared start time. Browse viewers may rate while others catch up; tournament progression waits for expected viewers to qualify on both clips. Outros can keep playing. Buffering alone does not qualify a viewer, and premature manual previews cannot beat the shared clock. Clients estimate the server clock from snapshot timestamps, keeping the best sample; because a snapshot always arrives after it was stamped, the estimate can lag the server but never run ahead of it, so completion reports cannot arrive early and strand a clip.

At 10,000 videos, automatic expansion pauses while refreshes and guest links continue. Metadata refresh aims for 21 days; stale records leave discovery at 30 days and maintenance clears their expired provider metadata. Browsing and hand dealing operate on the catalogue and never invoke provider search. Compact candidate-ID pools are briefly cached by indexed duration rules and invalidated by a database version after catalogue/rating changes. Completed result records retain bracket and video IDs rather than copies of provider metadata.

## Verification and operational limits

Automated tests cover rounding boundaries, automatic room start, late joiners, dropped viewers, muted-autoplay fallback, late-start seeking, automatic resync, link validation, automatic eligibility, privacy, disjoint hands, reservations/replacements, every bracket size 2–16, tied/zero ballots, stale commands, idempotent ratings, host transfer, and expiry. The backend smoke test uses local Cloudflare runtime rather than mocks.

Production checks verified real automatic imports, a successful collector health checkpoint, the six-hour trigger, a 216-video English-focused capacity check, visible YouTube playback, a saved room/public rating, and anonymous administration rejection. The owner verified authenticated administration and successful collector health in a regular browser. Thirty-two Apps Script import requests measured 1–6 ms of Worker CPU with no runtime exceptions, below the free-tier limit in this sample. Signed imports use explicit UTF-8 for titles containing emoji or non-Latin characters.

The outro/discovery update verified real playback with rating controls available at 8/10 reported seconds, plus player regression tests without an end event. A longer sample of 65 imports measured 1–14 ms CPU, with successful outcomes and no exceptions. Collector batches were subsequently reduced from ten to five records to give the nominal free-tier CPU budget more headroom. The retired generic pool remains outside discovery after refresh. Capacity is checked against the current eligible pool, so tighter length/language rules may support fewer random hands until further collection; favourite-link rooms still support sixteen members.

The five-record verification run finished in 87 seconds. Its 83 sampled imports all succeeded without exceptions or resource-limit failures: 81 measured <=10 ms CPU, with two spikes at 11 and 15 ms. Cloudflare [documents occasional CPU-limit flexibility](https://developers.cloudflare.com/workers/platform/limits/#cpu-time), so this is a measured sample, not a guarantee that every invocation stays under 10 ms. Sustained limit failures require further profiling/batch reduction; no paid upgrade is enabled. Before the community-playlist migration, the checked English-focused pool held 621 eligible candidates. That older source pool is now retired; current capacity comes from the replacement playlists.

Remaining beta checks: YouTube ads/autoplay/buffering and very short videos on iPhone Safari/Android Chrome, a real 16-person session, and actual GitHub Pages publication. Simulated playback cannot verify these. YouTube controls and branding remain visible; playback synchrony is best-effort, and each viewer must reach the viewing threshold before voting.

On 7 October 2026, two bounded community-playlist priming runs completed in 29 and 27 seconds. The replacement catalogue contains 237 eligible complete videos, including the supplied “Literally on the Freeway” (14s), “car doggo” (10s), “Гарри's Mod” (5s), and “Yeah, I'm Man” (17s). Its default English/unknown-language pool holds 211 candidates; the live capacity endpoint reports sixteen available ten-video hands. After migration 0003, every active discoverable record comes from one of the four supplied playlists, with zero out-of-range durations. Earlier records and ratings remain stored. Related playlist discovery is configured but did not run during priming because the unchanged daily search counter was already at its limit. Scheduled pagination and related discovery continue within the existing free-tier budgets.

On 8 October 2026 the watch-screen update was checked on production: a real clip played, NEXT changed channel mid-clip with no error, theatre mode kept the YouTube player running with the rating strip in view, and the rating strip unlocked at the threshold. The API Worker and Pages frontend were deployed from the same commit.

Guest-only participation cannot establish one human per credential. Server-issued tokens, deduplication, IP/guest rate limits and optional Turnstile reduce casual manipulation. No account, voice-chat, upload, prize, or monetization feature is included.

## Source map

[Discovery source audit](docs/discovery-sources.md) records the four additional channel checks and Reddit references. The four community playlists remain primary; approved creator uploads rotate through the existing fifth page after running `configureSupplementarySources`. No extra scheduled work or paid service is introduced. The New arrivals page has a clip list and previous/next controls above the player; the Hall of Fame has duration filter tabs and scrolls opened previews into view. Both honor reduced-motion preferences.

`shared/` contains provider eligibility and the game engine. `worker/` contains authenticated APIs, rooms, catalogue, and rate limits. `src/` contains the responsive interface and visible YouTube adapter. `collector/` runs discovery externally. `migrations/` defines D1. `.github/workflows/` performs checks and optional Pages publication, not live data collection.

Provider documentation: [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas), [YouTube search](https://developers.google.com/youtube/v3/docs/search/list), [YouTube policies](https://developers.google.com/youtube/terms/developer-policies), [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/).
