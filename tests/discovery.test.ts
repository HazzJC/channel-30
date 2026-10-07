import { describe, it, expect } from "vitest";
import { discoveryEnabled } from "../shared/discovery";
describe("automatic discovery preferences", () => {
  for (const source of [
    "automatic",
    "automatic:absurdist-v1",
    "setup:public-comedy-playlists",
    "refresh",
    "playlist:haiku-v1:invalid",
    "unlabelled",
  ])
    it(`does not revive the retired discovery route: ${source}`, () =>
      expect(discoveryEnabled(source)).toBe(false));
  for (const source of [
    "playlist:haiku-v1:PLv3TTBr1W_9tppikBxAE_G6qjWdBljBHJ",
    "playlist:haiku-v1:PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm",
    "guest",
  ])
    it(`allows source-backed clips without a title keyword judgement: ${source}`, () =>
      expect(discoveryEnabled(source)).toBe(true));
});
