export const DISCOVERY_PROFILE = "haiku-v1";
export const DISCOVERY_SOURCE = "playlist:haiku-v1:";

// Membership in a chosen community playlist supplies the taste preference.
// Titles like "car doggo" remain eligible; technical checks still apply to every clip.
export function discoveryEnabled(source: string) {
  return (
    /^playlist:haiku-v1:PL[\w-]{10,80}$/.test(source) ||
    ["guest", "local-simulation", "smoke-test"].includes(source)
  );
}
