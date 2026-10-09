import { describe, it, expect } from "vitest";
import { discoveryEnabled, sourceId } from "../shared/discovery";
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
      expect(discoveryEnabled(source, "active")).toBe(false));
  for (const source of [
    "playlist:haiku-v1:PLv3TTBr1W_9tppikBxAE_G6qjWdBljBHJ",
    "playlist:haiku-v1:UUjWsE9cjRu5gImk99yFhwVg",
  ]) {
    it(`allows registry sources without a title keyword judgement: ${source}`, () => {
      expect(discoveryEnabled(source, "active")).toBe(true);
      expect(discoveryEnabled(source, "probation")).toBe(true);
    });
    it(`keeps retired or unregistered sources out of discovery: ${source}`, () => {
      expect(discoveryEnabled(source, "retired")).toBe(false);
      expect(discoveryEnabled(source)).toBe(false);
    });
  }
  it("always allows guest links and test fixtures", () => {
    for (const source of ["guest", "local-simulation", "smoke-test"])
      expect(discoveryEnabled(source)).toBe(true);
  });
  it("extracts registry ids only from well-formed playlist sources", () => {
    expect(sourceId("playlist:haiku-v1:UU4mvIQntW-fX27Ez-U-KDHw")).toBe(
      "UU4mvIQntW-fX27Ez-U-KDHw",
    );
    expect(sourceId("playlist:haiku-v1:UUunapprovedchannel1234")).toBeNull();
    expect(sourceId("automatic")).toBeNull();
  });
});
