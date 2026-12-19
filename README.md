# Clip Clash

![Clip Clash home page: "Funniest clip wins." beside a cartoon TV showing an A vs B match-up](docs/screenshots/home.png)

**The 30-second comedy knockout.** Get dealt ten tiny videos, back your funniest, and let the room crown a champion. Channel surf short comedy solo or with friends as a warm-up.

**Play it:** https://channel-30.pages.dev · **Created by** [Harry Chapman](https://github.com/HazzJC)

| Theatre mode with the rating strip                              | Hall of Fame                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ![A clip playing in theatre mode](docs/screenshots/theatre.png) | ![Hall of Fame cards for each clip length](docs/screenshots/hall-of-fame.png) |

## How it plays

- **Clash (the tournament):** everyone is dealt ten private clips (or nominates a favourite link), picks their funniest, and the clips go head-to-head A vs B. The room votes anonymously, with byes, a tied revote and a random draw if it's still level, until one champion is left.
- **Surf (the warm-up):** the host holds the remote and changes channel whenever they like. Everyone rates each clip with five little TV-mascot faces, and anyone can vote to skip.
- **New arrivals and Hall of Fame:** browse the newest clips solo, rate them, and see the best-rated clips for every length.
- **Watching together:** players sync to the server clock, so countdowns line up across devices. Late joiners jump to the current moment, drifting viewers get caught up, and blocked autoplay falls back to muted with a "Tap for sound" chip.
- **Every length from 1 to 30 seconds**, picked with a two-handled slider.
- **No accounts:** guests join from a link. Rooms handle reconnects, spectators and host hand-over.

The look is Saturday-morning cartoon TV: thick outlines, a chunky illustrated CRT around every player, and Web Audio sound effects synthesised in the browser (no audio files). It respects reduced-motion preferences, and text contrast is checked against WCAG AA.

## How it works

| Part        | Tech                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------- |
| Frontend    | React + TypeScript (Vite), static on Cloudflare Pages                                         |
| Rooms       | Cloudflare Workers + SQLite Durable Objects, one per room                                     |
| Catalogue   | Cloudflare D1: clips, ratings, sources                                                        |
| Discovery   | Google Apps Script collector, which reads curated YouTube playlists through the official API  |
| Admin       | Protected by Cloudflare Access                                                                |

Clips play in the official YouTube embed. Nothing is downloaded or scraped. The collector runs every few hours, aims at the clip lengths the catalogue is shortest on, and imports clips that are public, embeddable and 1 to 30 seconds long. Clips the crowd rates poorly retire automatically. Everything runs on free tiers that stop rather than bill.

```
shared/      game engine and provider eligibility rules
worker/      APIs, rooms, catalogue, rate limits
src/         responsive interface and YouTube player adapter
collector/   Apps Script discovery job
migrations/  D1 schema
```

## Run locally

Node 24 or later is recommended.

```sh
npm install
npm run setup:local   # writes ignored random local secrets
npm run db:local
npm run dev
```

Open `http://127.0.0.1:5173` (the API runs on port 8787). Local mode uses 180 clearly labelled **simulated clips**. To test as different guests, use separate browser profiles.

- `npm test` runs the game, eligibility, collector and planner tests.
- `npm run smoke` exercises the running local backend end to end, including a two-player tournament and a full 16-player deal.
- `npm run build` type-checks and builds `dist/`.

## Deploy your own

1. **Backend:** create a D1 database (`npx wrangler d1 create channel-30`), put its ID in `wrangler.jsonc`, and set `ALLOWED_ORIGINS`. Add the secrets `GUEST_SECRET`, `COLLECTOR_SECRET` and `YOUTUBE_API_KEY` with `npx wrangler secret put`. Then run `npm run db:remote` and `npm run deploy:api`.
2. **Admin:** protect `/api/admin*` with a Cloudflare Access application and set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. Admin routes fail closed without it.
3. **Frontend:** build with `VITE_API_BASE` set to your Worker origin and deploy `dist/` to Cloudflare Pages (or use the included GitHub Pages workflow).
4. **Collector:** copy `collector/Collector.gs` and `collector/appsscript.json` into a new Apps Script project. Enable the YouTube Data API v3, set the `API_BASE` and `COLLECTOR_SECRET` Script Properties, then run `installCollector`.
5. **Optional:** set `TURNSTILE_SECRET` and `VITE_TURNSTILE_SITE_KEY` to require a challenge for guest creation.

Never commit `.dev.vars` or keys, and never put secrets in `VITE_*` variables.

See [docs/discovery-sources.md](docs/discovery-sources.md) for how clip sources are chosen.
