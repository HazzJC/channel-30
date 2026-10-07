# Discovery sources

The four successful community meme playlists remain primary sources. Four pages per normal run visit those playlists; the fifth page rotates through supplemental and related playlists. This uses the existing five-page budget, five-record import batches and daily quota counters. The last thirty-clip review batch is preserved.

## Requested channel audit — 7 October 2026

The official YouTube API checked the latest fifty public uploads from each channel. These counts apply to this sample, not the whole channel. Automatic eligibility checks cover complete reported duration of 1–30 seconds, embedding/public status and known live, age and kids restrictions. Ratings still establish funniness.

| Channel                                                         | Eligible / checked | Scheduled uploads source   |
| --------------------------------------------------------------- | ------------------ | -------------------------- |
| [Gianni Matragrano](https://www.youtube.com/@giannimatragrano)  | 35 / 50            | `UUjWsE9cjRu5gImk99yFhwVg` |
| [Luke Correia](https://www.youtube.com/@lukecorreia)            | 43 / 50            | `UU4mvIQntW-fX27Ez-U-KDHw` |
| [ProZD](https://www.youtube.com/@prozd)                         | 9 / 50             | `UU6MFZAOHXlKK1FI7V0XQVeA` |
| [Man Carrying Thing](https://www.youtube.com/@mancarryingthing) | 0 / 50             | `UUPdaxSov0mgwh77JvjQO2jQ` |

Man Carrying Thing remains a bounded supplemental source: saved pagination can explore older uploads, but longer videos are never cut into excerpts. Only these four approved upload playlists are accepted by the backend; unrelated upload channels remain excluded. `configureSupplementarySources` installs them without resetting primary source progress, credentials, triggers or quota counters. It was run successfully on the live Apps Script collector.

## Reddit references

- [YouTube Haiku](https://www.reddit.com/r/youtubehaiku/) provides the short, low-context comedy reference and includes YouTube link posts.
- [Play It Again Sam](https://www.reddit.com/r/PlayItAgainSam/), [Unexpected](https://www.reddit.com/r/Unexpected/) and [Perfectly Cut Screams](https://www.reddit.com/r/perfectlycutscreams/) provide additional style references. The sampled public feed pages did not expose direct YouTube links; this is not a claim about every post.

The app currently plays YouTube videos. It does not scrape native Reddit video files or add a new player/provider dependency. Related YouTube playlist queries now also cover Perfectly Cut Screams, Play It Again Sam and unexpected short memes. All discovered candidates still pass provider metadata checks; neither a subreddit description nor a playlist title guarantees duration, language or quality.

Provider metadata is refreshed through the existing collector. The 21-day refresh target, 30-day stale exclusion, 10,000-record expansion cap, runtime deadline and free-tier billing protections remain unchanged.
