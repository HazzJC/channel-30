export const DISCOVERY_PROFILE = "haiku-v1";
export const DISCOVERY_SOURCE = "playlist:haiku-v1:";
const supplementaryUploads = new Set([
  "UUjWsE9cjRu5gImk99yFhwVg",
  "UU4mvIQntW-fX27Ez-U-KDHw",
  "UU6MFZAOHXlKK1FI7V0XQVeA",
  "UUPdaxSov0mgwh77JvjQO2jQ",
]);

// Membership in a chosen community playlist supplies the taste preference.
// Titles like "car doggo" remain eligible; technical checks still apply to every clip.
export function discoveryEnabled(source: string) {
  return (
    /^playlist:haiku-v1:PL[\w-]{10,80}$/.test(source) ||
    (source.startsWith(DISCOVERY_SOURCE) &&
      supplementaryUploads.has(source.slice(DISCOVERY_SOURCE.length))) ||
    ["guest", "local-simulation", "smoke-test"].includes(source)
  );
}
