# Discovery sources

Since 9 October 2026, discovery sources are **data in the Worker's D1 `sources` table**, not a hardcoded list. The collector asks the Worker what to read each run, and sources are found, scored, promoted and retired automatically. The Admin screen can retire or reactivate any source and remove individual clips.

## Goal

**80 clips at every length from 1s to 30s** in the default English/unknown pool, enough for an 8-player exact-length game. The target is the `COVERAGE_TARGET` Worker variable. On 9 October 2026 the pool held 909 clips: 1, 3, 9 and 19 at 1–4s, and 10–17 at each of 24–29s, about 1,540 short of target.

## How a run decides what to read

`POST /api/collector/plan` (logic in `shared/collection.ts`) returns:

1. **Deficits:** per length, `max(0, target − clips)`.
2. **Visits**, in order:
   - every seed source not read in 24 hours gets a page, so trusted sources keep refreshing;
   - one page for the probation source waiting longest;
   - the rest by **expected gap-filling yield**: how well a source's past clips match the missing lengths, times its acceptance rate. The best source takes up to 3 consecutive pages before the next one gets any.
     Finished playlists are skipped for 7 days and then re-read from page 1, which also picks up a creator's new uploads.
3. **A playlist search query** aimed at the band furthest behind: short (1–4s), mid (5–15s) or long (16–30s).

Once every length is covered, runs only do upkeep: seed visits and one trial page.

## Sources

| Origin  | How it joins                                                                                    | Quality gate          |
| ------- | ----------------------------------------------------------------------------------------------- | --------------------- |
| seed    | Migration 0004: the four community playlists, four approved creators, earlier related playlists | Technical checks only |
| search  | A playlist found by the run's targeted search                                                   | Popularity floor      |
| creator | The uploads playlist of a channel with 2+ curated clips                                         | Popularity floor      |

New search and creator sources start **on probation** (at most 40 at once). After each page:

- **Promoted** to active after 50+ candidates with at least 15% accepted.
- **Retired** (`low-yield`) after three or more pages under 5% accepted. Seeds are never auto-retired for low yield.
- **Retired** (`unavailable`) if the playlist disappears.

The **popularity floor** is recalibrated daily to the 10th percentile of views and like ratio among seed clips (bounded to 1,000–100,000 views and 0.2–3% likes; 5,000 views and 0.5% until 100 seed clips have stats). Hidden like counts don't count against a clip.

## Ratings feedback

The daily maintenance job retires, reversibly:

- clips with 8+ ratings across 3+ sessions and a ranking score `(sum + 30) / (count + 10)` of 2.4 or less (`low-rated`);
- sources whose clips average 2.3 or less over 30+ ratings.

## Curation

Admin → **Curate the catalogue**: filter by length, source and status, sort by newest, lowest rated or fewest views, preview in the TV, and remove with one click (reason chips) or in bulk. Removal blocks re-ingestion. Automatically retired clips can be restored. Admin → **Sources** shows each source's status, clips, short/long yield, fill rate, average views and rating, with retire/reactivate.

## Vetted additions, 9 October 2026

Found by YouTube playlist searches for regret-style, shitpost, classic, surreal and vine playlists, then measured on the first 50–300 items of each playlist page (share of complete videos of 30 seconds or less, length spread, typical views) before adding. "Short" below is that share.

| Playlist                                                                                                                                                                 | Videos | Short | Added as       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ----- | -------------- |
| [Instant Regret Clicking This Playlist 2.0](https://www.youtube.com/playlist?list=PLv3TTBr1W_9vPB6WPEnPwOpLYeZQW5tuD) (EpicDonutDude, same curator as the original seed) | 4,681  | 87%   | Seed (trusted) |
| [Short and sweet meme compilation playlist](https://www.youtube.com/playlist?list=PL776Ott7e45ZvDrMs48pE0-58k2Ryexeq)                                                    | 1,141  | 74%   | Active         |
| [Funny memes vol. 1 (clean edition)](https://www.youtube.com/playlist?list=PLCazC1h_OKq_pctpdBvUgNnIWISRrE-C2)                                                           | 568    | 59%   | Active         |
| [Best memes on Earth](https://www.youtube.com/playlist?list=PL1CKJYkUPl8X_frJs6JcDFcRkg1jESd0g)                                                                          | 293    | 73%   | Active         |
| [under 1 min memes](https://www.youtube.com/playlist?list=PLaCKO8OAWnEttjbBMEz1HapDe1jmocJEX)                                                                            | 285    | 87%   | Active         |
| [Instant regret clicking this playlist](https://www.youtube.com/playlist?list=PLDKS5v-D5utnp8lqRT2rjWTWAC_jr7-Wi) (Tanner H)                                             | 229    | 95%   | Active         |
| [Instant regret playlist (clean)](https://www.youtube.com/playlist?list=PLl9hVIbPe5iwA8KfX_zCJUgx5NllQ_w_d)                                                              | 81     | 92%   | Active         |
| [Memes](https://www.youtube.com/playlist?list=PLD-A85c3FPIM-hqDKnJyAlgp-Gby4OkFL) (seeegle)                                                                              | 78     | 73%   | Active         |
| [Instant Regret Clicking this playlist (Memes)](https://www.youtube.com/playlist?list=PL4vxyf62gjf65_yWongds4BM7PLiWWxME) (Megatorri)                                    | 32     | 79%   | Active         |
| [Memes the second one](https://www.youtube.com/playlist?list=PLM9C3y2eZjmu1wL8nCpzM7Ij91uaWBnuA)                                                                         | 51     | 72%   | Active         |
| [The Memes Of 2010s](https://www.youtube.com/playlist?list=PLYwq8WOe86_xGmR7FrcJq8Sb7VW8K3Tt2)                                                                           | 162    | 44%   | Active         |
| [NOSTALGIA Classic Videos-Memes 2005-NOW](https://www.youtube.com/playlist?list=PLIe1AMb9rGpDpGRXYnTyleUreMnQKsl3r)                                                      | 4,833  | 12%   | Trial          |
| [Classic Meme Playlist](https://www.youtube.com/playlist?list=PLHZSz_BORVOyimb9h8ppmrHHoGVrwaXuI)                                                                        | 48     | 26%   | Trial          |

Active non-seed sources still pass the popularity floor. Considered and skipped: "Shitpost Status" (every video has the same title), meme-template lists (raw clips for editing), cursed and uncanny lists (horror tone, mostly long), and vine-creator lists that are mostly long compilations. Retired by hand the same day: "Wubbzy perfectly cut screams" (long fan compilations of a preschool show) and "Haiku in many languages" (literal poetry readings).

## Vetted additions, 11 October 2026

By 11 October the English/unknown pool held 3,525 clips, 312 short of 80 per length. The gaps were at the extremes: 1s (2 clips), 2s (15), 3s (43) and 24–29s (51–71 each). Playlist searches aimed at those bands were measured on each playlist's first page (up to 100 items) before adding.

| Playlist                                                                                                                    | Videos | ≤30s | 1–3s | 24–30s | Added as                              |
| --------------------------------------------------------------------------------------------------------------------------- | ------ | ---- | ---- | ------ | ------------------------------------- |
| [The Shortest Video on Youtube Series](https://www.youtube.com/playlist?list=PL1EBE78CC528B52E8)                            | 1,004  | 100% | 100  | 0      | Active                                |
| [Short Videos](https://www.youtube.com/playlist?list=PL9FUXHTBubp-_e0wyNu1jfVVJ2QVAi5NW)                                    | 315    | 99%  | 12   | 10     | Active                                |
| [Laughter Is All We Have Left. 450 funny videos under 30 seconds](https://www.youtube.com/playlist?list=PL0742AA9A177449BD) | 441    | 88%  | 1    | 16     | Active                                |
| [Short funny videos](https://www.youtube.com/playlist?list=PLPPomK5QKeyWV7PYC9s-PxrDhVIDpt4Oe)                              | 120    | 63%  | 3    | 8      | Active                                |
| [Best YLYL Videos](https://www.youtube.com/playlist?list=PL6WHJUJ5a3FmDPxntvFlzU_v_kKkSOQDs)                                | 72     | 92%  | 6    | 1      | Active                                |
| [YLYL memes](https://www.youtube.com/playlist?list=PLLtv6Pp4ZKTX0R6BookgcaIiUz3Uyp7BM)                                      | 91     | 87%  | 7    | 2      | Active                                |
| [Best vines of all time](https://www.youtube.com/playlist?list=PLM8pQyIC00Q-sK_q-W1rMBC4dgQgiVc1y)                          | 87     | 99%  | 1    | 0      | Trial (mostly 4–15s, already covered) |
| [Funny 20 second videos](https://www.youtube.com/playlist?list=PLp0Zrc_iiRznisCOlebIg0mven-z9CWom)                          | 40     | 76%  | 1    | 3      | Trial                                 |

One clip in the "Laughter" playlist with a racial slur in its title (`-wuvMnkyPkE`) was blocked before import. Active non-seed sources still pass the popularity floor. Considered and skipped: perfectly-cut-screams lists (mostly long compilations despite the name), "1 second of…" animation series (the videos are minutes long), meme sound-effect and template lists (raw clips for editing), and SML-themed lists.

Probation is at its cap with several automatically found trial sources that look off-taste (for example Skibidi Toilet bloopers, Sprunki and "Countryhumans react" playlists). They were left for the owner to retire from Admin → Sources.

## Earlier source audits

### Requested channel audit, 7 October 2026

The official YouTube API checked the latest fifty public uploads from each channel. These counts apply to that sample, not the whole channel. All four are seeds.

| Channel                                                         | Eligible / checked | Uploads source             |
| --------------------------------------------------------------- | ------------------ | -------------------------- |
| [Gianni Matragrano](https://www.youtube.com/@giannimatragrano)  | 35 / 50            | `UUjWsE9cjRu5gImk99yFhwVg` |
| [Luke Correia](https://www.youtube.com/@lukecorreia)            | 43 / 50            | `UU4mvIQntW-fX27Ez-U-KDHw` |
| [ProZD](https://www.youtube.com/@prozd)                         | 9 / 50             | `UU6MFZAOHXlKK1FI7V0XQVeA` |
| [Man Carrying Thing](https://www.youtube.com/@mancarryingthing) | 0 / 50             | `UUPdaxSov0mgwh77JvjQO2jQ` |

Longer videos are never cut into excerpts.

### Reddit references

- [YouTube Haiku](https://www.reddit.com/r/youtubehaiku/) provides the short, low-context comedy reference.
- [Play It Again Sam](https://www.reddit.com/r/PlayItAgainSam/), [Unexpected](https://www.reddit.com/r/Unexpected/) and [Perfectly Cut Screams](https://www.reddit.com/r/perfectlycutscreams/) inform the targeted search queries.

The app plays YouTube videos only. It does not scrape Reddit or add another provider. Neither a subreddit, a playlist title nor popularity guarantees duration, language or quality; ratings and curation do the rest.

## Limits

1–2s clips are rare on YouTube (the 1s length only takes 1.0–1.49s clips), so those lengths may stay below target. The Admin chart marks lengths with no new clips in a week rather than lowering the quality gates. The 21-day refresh target, 30-day stale exclusion, 10,000-record expansion cap, runtime deadline and free-tier billing protections are unchanged.
