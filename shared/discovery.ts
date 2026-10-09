export const DISCOVERY_PROFILE = "haiku-v1";
export const DISCOVERY_SOURCE = "playlist:haiku-v1:";
export type SourceStatus = "probation" | "active" | "retired";

// A public playlist (PL…) or a channel's uploads playlist (UU + 22 characters).
export function validSourceId(id: string) {
  return /^PL[\w-]{10,80}$/.test(id) || /^UU[\w-]{22}$/.test(id);
}
export function sourceId(source: string) {
  if (!source.startsWith(DISCOVERY_SOURCE)) return null;
  const id = source.slice(DISCOVERY_SOURCE.length);
  return validSourceId(id) ? id : null;
}

// Sources are data in the D1 registry: membership of an active or probation source
// supplies the taste preference, so titles like "car doggo" stay eligible. Technical
// checks still apply to every clip. Guest links and test fixtures need no source.
export function discoveryEnabled(source: string, status?: SourceStatus) {
  if (["guest", "local-simulation", "smoke-test"].includes(source)) return true;
  return (
    sourceId(source) !== null && (status === "active" || status === "probation")
  );
}
