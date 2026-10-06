import { describe, it, expect } from "vitest";
import { discoveryMatches } from "../shared/discovery";
describe("automatic discovery preferences", () => {
  for (const title of [
    "VINE BOOM sound effect",
    "funny animal compilation",
    "funnycats #shorts",
    "Cute dogs",
    "Try not to laugh",
    "meme sound effects pack",
    "Bombardiro Krokodil #brainrot",
    "#googoogaga #humohumo #surreal #shitpost",
    "a dog sneezing",
  ])
    it(`filters obvious generic metadata: ${title}`, () =>
      expect(discoveryMatches({ snippet: { title } })).toBe(false));
  for (const title of [
    "surreal shitpost",
    "an inexplicable rectangle",
    "absurdist animation",
    "the council has decided",
  ])
    it(`keeps low-context titles: ${title}`, () =>
      expect(discoveryMatches({ snippet: { title } })).toBe(true));
});
