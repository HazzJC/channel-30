export const DISCOVERY_SOURCE = "automatic:absurdist-v1";

// Cheap title/channel signals, not a judgement of a video's humour or spoken language.
// Guest links bypass this preference filter, while technical eligibility still applies.
export function discoveryMatches(item: any) {
  const text = `${item?.snippet?.title || ""} ${item?.snippet?.channelTitle || ""}`;
  const title = String(item?.snippet?.title || "");
  const hashtags = title.match(/#[\p{L}\p{N}_]+/gu) || [];
  const caption = title.replace(/#[\p{L}\p{N}_]+/gu, "").trim();
  if (hashtags.length >= 4 && caption.split(/\s+/).filter(Boolean).length < 3)
    return false;
  return (
    !/(?:vine[\s_-]*boom|sound[\s_-]*effects?|sfx|try\s+not\s+to\s+laugh|compilations?|funny[\s_#-]*(?:animals?|pets?|cats?|dogs?)|(?:animals?|pets?|cats?|dogs?)[\s_#-]*(?:funny|fails?)|#(?:funnyanimals|funnypets|catvideos|dogvideos)|cute\s+(?:animals?|pets?|cats?|dogs?)|baby\s+shark|cocomelon)/i.test(
      text,
    ) &&
    !/(?:\b(?:cats?|dogs?|kittens?|puppies|animals?|pets?|brainrot|skibidi|tralalero|bombardiro|googoogaga|humohumo)\b|tung\s*tung\s*sahur|#(?:brainrot|catvideos|dogvideos|funnycats|funnydogs))/i.test(
      text,
    )
  );
}
