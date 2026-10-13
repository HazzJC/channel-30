/* Clip Clash (formerly Channel 30): community playlist metadata only. No video downloads or AI processing. */
var C30 = {
  pagesPerRun: 12, // the Worker's plan may ask for fewer once every length is covered
  gapPages: 25, // collectForGaps: a manual catch-up run
  refresh: 250,
  deadlineMs: 240000,
  importSize: 5,
  dailySearches: 20,
  dailyReads: 2000,
  profile: "haiku-v1",
  // The manual review tool still samples the four original community playlists.
  playlists: [
    "PLv3TTBr1W_9tppikBxAE_G6qjWdBljBHJ", // EpicDonutDude: Instant Regret
    "PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm", // Instant Regret (Memes)
    "PLfINogWdDN60ooq4cglyFNzya34TkJaJQ", // Ancient Memes and internet classics
    "PLHEBsC_NxJ_R3KnXJa4BfF7NEbnNvW_jg", // ancient memes
  ],
};
// Popularity and channel ride along in the same videos.list call (still one quota unit).
var VIDEO_PART =
  "snippet,contentDetails,status,liveStreamingDetails,statistics";
var VIDEO_FIELDS =
  "items(id,snippet(title,channelId,channelTitle,defaultAudioLanguage,defaultLanguage,liveBroadcastContent),contentDetails(duration,contentRating),status(privacyStatus,embeddable,madeForKids),liveStreamingDetails,statistics(viewCount,likeCount))";
function configureCommunityDiscovery() {
  var p = requireConfig_();
  p.setProperty("DISCOVERY_PROFILE", C30.profile);
  p.setProperty("PLAYLIST_IDS", JSON.stringify(C30.playlists));
  if (!p.getProperty("playlistCursor")) p.setProperty("playlistCursor", "0");
  // Keep credentials, triggers, pending batches, page progress and quota counters unchanged.
}
function installCollector() {
  requireConfig_();
  ScriptApp.getProjectTriggers()
    .filter(function (t) {
      return t.getHandlerFunction() === "collectVideos";
    })
    .forEach(function (t) {
      ScriptApp.deleteTrigger(t);
    });
  ScriptApp.newTrigger("collectVideos").timeBased().everyHours(3).create();
}
function requireConfig_() {
  var p = PropertiesService.getScriptProperties();
  if (
    !/^https:\/\//.test(p.getProperty("API_BASE") || "") ||
    !(p.getProperty("COLLECTOR_SECRET") || "")
  )
    throw new Error(
      "Set API_BASE (HTTPS Worker origin) and COLLECTOR_SECRET in Script Properties.",
    );
  return p;
}
function signedPost_(path, data) {
  var p = requireConfig_(),
    body = JSON.stringify(data),
    stamp = String(Date.now());
  var signature = Utilities.computeHmacSha256Signature(
    stamp + "." + path + "." + body,
    p.getProperty("COLLECTOR_SECRET"),
    Utilities.Charset.UTF_8,
  )
    .map(function (b) {
      return ("0" + ((b + 256) % 256).toString(16)).slice(-2);
    })
    .join("");
  var r = UrlFetchApp.fetch(
    p.getProperty("API_BASE").replace(/\/$/, "") + path,
    {
      method: "post",
      contentType: "application/json; charset=utf-8",
      // Sign and send exactly the same UTF-8 bytes, including emoji in video titles.
      payload: Utilities.newBlob(body).getBytes(),
      headers: { "X-Timestamp": stamp, "X-Signature": signature },
      muteHttpExceptions: true,
    },
  );
  var status = r.getResponseCode();
  if (status < 200 || status >= 300)
    throw new Error(
      "Collector endpoint " +
        path +
        " failed (" +
        status +
        "): " +
        r.getContentText().slice(0, 250),
    );
  return JSON.parse(r.getContentText());
}
function budget_(kind) {
  var p = PropertiesService.getScriptProperties(),
    day = new Date().toISOString().slice(0, 10),
    key = "budget:" + kind;
  var stored = JSON.parse(p.getProperty(key) || "{}");
  if (stored.day !== day) stored = { day: day, count: 0 };
  var limit = kind === "search" ? C30.dailySearches : C30.dailyReads;
  if (stored.count >= limit)
    throw new Error(kind + " daily collection budget reached.");
  stored.count++;
  p.setProperty(key, JSON.stringify(stored));
}
// YouTube sometimes answers with a passing server error ("Internal error
// encountered"). One hiccup shouldn't cost a whole run, so transient errors are
// retried twice with a short pause; quota and permission errors fail at once.
// Every attempt still counts against the daily budget.
var TRANSIENT = /internal error|backend ?error|service unavailable|timed? ?out|try again|deadline/i;
function youtube_(resource, part, options) {
  for (var attempt = 0; ; attempt++) {
    budget_(resource === "Search" ? "search" : "read");
    try {
      return YouTube[resource].list(part, options);
    } catch (e) {
      if (attempt >= 2 || !TRANSIENT.test(String((e && e.message) || e)))
        throw e;
      Utilities.sleep(1500 * (attempt + 1));
    }
  }
}
function savePending_(data) {
  var p = PropertiesService.getScriptProperties(),
    encoded = Utilities.base64Encode(
      JSON.stringify(data),
      Utilities.Charset.UTF_8,
    ),
    parts = Math.ceil(encoded.length / 8000);
  // Properties allow 9 KiB per value. ASCII chunks also handle multilingual titles safely.
  for (var i = 0; i < parts; i++)
    p.setProperty("pendingPart:" + i, encoded.slice(i * 8000, (i + 1) * 8000));
  p.setProperty("pendingParts", String(parts));
}
function readPending_() {
  var p = PropertiesService.getScriptProperties(),
    parts = Number(p.getProperty("pendingParts") || 0),
    encoded = "";
  if (!parts) {
    var legacy = p.getProperty("pendingImport");
    return legacy ? JSON.parse(legacy) : null;
  }
  for (var i = 0; i < parts; i++) {
    var part = p.getProperty("pendingPart:" + i);
    if (!part) throw new Error("Incomplete pending import checkpoint.");
    encoded += part;
  }
  return JSON.parse(
    Utilities.newBlob(Utilities.base64Decode(encoded)).getDataAsString("UTF-8"),
  );
}
function clearPending_() {
  var p = PropertiesService.getScriptProperties(),
    parts = Number(p.getProperty("pendingParts") || 0);
  p.deleteProperty("pendingParts");
  p.deleteProperty("pendingImport");
  for (var i = 0; i < parts; i++) p.deleteProperty("pendingPart:" + i);
}
function importItems_(items, missing, source, runId, deadline) {
  var records = items
    .map(function (item) {
      return { item: item };
    })
    .concat(
      missing.map(function (id) {
        return { missing: id };
      }),
    );
  var accepted = 0;
  for (var i = 0; i < records.length; i += C30.importSize) {
    if (Date.now() > deadline)
      throw new Error(
        "Execution budget reached; acknowledged batches remain saved.",
      );
    var chunk = records.slice(i, i + C30.importSize),
      data = {
        batchId: runId + ":" + source + ":" + i,
        source: source,
        items: chunk
          .filter(function (r) {
            return r.item;
          })
          .map(function (r) {
            return r.item;
          }),
        missingIds: chunk
          .filter(function (r) {
            return r.missing;
          })
          .map(function (r) {
            return r.missing;
          }),
      };
    // Persist the exact pending payload before transmission. The next run retries it first.
    savePending_(data);
    var result = signedPost_("/api/collector/import", data);
    accepted += result.accepted || 0;
    clearPending_();
  }
  return accepted;
}
function inspect_(ids, source, runId, deadline, stats, page) {
  var accepted = 0;
  for (var i = 0; i < ids.length; i += 50) {
    if (Date.now() > deadline) throw new Error("Execution budget reached.");
    var batch = ids.slice(i, i + 50),
      response = youtube_("Videos", VIDEO_PART, {
        id: batch.join(","),
        fields: VIDEO_FIELDS,
      }),
      items = response.items || [];
    var found = {};
    items.forEach(function (v) {
      found[v.id] = true;
    });
    var eligible =
      source === "refresh" ? items : items.filter(candidateEligible_);
    if (page) page.eligible += eligible.length;
    accepted += importItems_(
      eligible,
      source === "refresh"
        ? batch.filter(function (id) {
            return !found[id];
          })
        : [],
      source,
      runId + ":" + i,
      deadline,
    );
    if (stats && source !== "refresh")
      stats.filtered += items.length - eligible.length;
  }
  return accepted;
}

function candidateEligible_(item) {
  if (!item) return false;
  var m =
    /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(
      (item.contentDetails && item.contentDetails.duration) || "",
    );
  var duration = m
    ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
    : NaN;
  return (
    duration >= 1 &&
    duration <= 30 &&
    item.status &&
    item.status.privacyStatus === "public" &&
    item.status.embeddable === true &&
    item.status.madeForKids !== true &&
    item.snippet &&
    item.snippet.liveBroadcastContent === "none" &&
    !(
      item.contentDetails.contentRating &&
      item.contentDetails.contentRating.ytRating === "ytAgeRestricted"
    ) &&
    !item.liveStreamingDetails
  );
}
// A bounded manual taste check. The scheduled collector keeps its normal budget.
function collectReviewVideos() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var start = Date.now(),
    deadline = start + C30.deadlineMs,
    runId = Utilities.getUuid(),
    stats = {
      runId: runId,
      ok: false,
      inspected: 0,
      accepted: 0,
      searches: 0,
      playlistPages: 0,
      refreshed: 0,
      filtered: 0,
      profile: C30.profile,
      reviewIds: [],
    };
  try {
    var p = requireConfig_(),
      pending = readPending_();
    if (pending) {
      signedPost_("/api/collector/import", pending);
      clearPending_();
    }
    if (p.getProperty("DISCOVERY_PROFILE") !== C30.profile)
      configureCommunityDiscovery();
    if (signedPost_("/api/collector/refresh", { limit: 1 }).expansionPaused) {
      stats.expansionPaused = true;
      stats.ok = true;
      return stats;
    }
    var seen = {},
      offset = 0,
      total = 1;
    while (offset < total && Date.now() < deadline) {
      var response = UrlFetchApp.fetch(
        p.getProperty("API_BASE") +
          "/api/catalogue?language=any&limit=100&offset=" +
          offset,
        { muteHttpExceptions: true },
      );
      if (response.getResponseCode() !== 200)
        throw new Error("Catalogue lookup failed.");
      var catalogue = JSON.parse(response.getContentText());
      total = catalogue.total;
      (catalogue.videos || []).forEach(function (v) {
        seen[v.id] = true;
      });
      offset += 100;
    }
    if (offset < total)
      throw new Error("Execution budget reached during deduplication.");
    var playlists = JSON.parse(p.getProperty("PLAYLIST_IDS") || "[]"),
      cursor = Number(p.getProperty("playlistCursor") || 0);
    for (
      var j = 0;
      j < 5 &&
      stats.reviewIds.length < 30 &&
      stats.inspected < 500 &&
      Date.now() < deadline;
      j++
    ) {
      var playlist = playlists[(cursor + j) % playlists.length],
        key = "page:" + playlist,
        params = {
          playlistId: playlist,
          maxResults: 50,
          fields: "nextPageToken,items(contentDetails/videoId)",
        };
      var token = p.getProperty(key);
      if (token) params.pageToken = token;
      var page = youtube_("PlaylistItems", "contentDetails", params),
        ids = (page.items || [])
          .map(function (item) {
            return item.contentDetails.videoId;
          })
          .filter(function (id) {
            return id && !seen[id];
          });
      var items = [];
      if (ids.length) {
        stats.inspected += ids.length;
        items =
          youtube_("Videos", VIDEO_PART, {
            id: ids.join(","),
            fields: VIDEO_FIELDS,
          }).items || [];
      }
      var eligible = items.filter(function (item) {
        var language =
          item.snippet &&
          (item.snippet.defaultAudioLanguage || item.snippet.defaultLanguage);
        return (
          candidateEligible_(item) &&
          (!language || language === "none" || /^en(?:-|$)/i.test(language))
        );
      });
      stats.filtered += items.length - eligible.length;
      var selected = eligible.slice(0, 30 - stats.reviewIds.length);
      stats.accepted += importItems_(
        selected,
        [],
        "playlist:haiku-v1:" + playlist,
        runId + ":review:" + j,
        deadline,
      );
      selected.forEach(function (item) {
        seen[item.id] = true;
        stats.reviewIds.push(item.id);
      });
      // A partial page remains for the next scheduled run, so unselected clips aren't lost.
      if (selected.length === items.filter(candidateEligible_).length) {
        if (page.nextPageToken) p.setProperty(key, page.nextPageToken);
        else p.deleteProperty(key);
        p.setProperty("playlistCursor", String(cursor + j + 1));
      }
      stats.playlistPages++;
    }
    stats.ok = true;
  } catch (e) {
    stats.error = String(e.message || e).slice(0, 500);
    console.error(stats.error);
  } finally {
    finish_(stats, start);
    lock.releaseLock();
  }
  return stats;
}
// Reads the pages the Worker's plan chose, reporting each one once its imports are
// acknowledged. Sources, priorities and promotion all live in the Worker.
function harvest_(visits, stats, runId, deadline) {
  var p = PropertiesService.getScriptProperties(),
    seen = {};
  for (var j = 0; j < visits.length && Date.now() < deadline; j++) {
    var source = String(visits[j]),
      key = "page:" + source,
      params = {
        playlistId: source,
        maxResults: 50,
        fields: "nextPageToken,items(contentDetails/videoId)",
      };
    var token = p.getProperty(key);
    if (token) params.pageToken = token;
    var response;
    try {
      response = youtube_("PlaylistItems", "contentDetails", params);
    } catch (e) {
      if (
        !/playlist.*(?:cannot be found|not found|notFound|private)/i.test(
          String(e.message || e),
        )
      )
        throw e;
      stats.unavailablePlaylists = (stats.unavailablePlaylists || []).concat([
        source,
      ]);
      signedPost_("/api/collector/progress", {
        source: source,
        unavailable: true,
      });
      p.deleteProperty(key);
      continue;
    }
    var ids = [];
    (response.items || []).forEach(function (item) {
      var id = item.contentDetails && item.contentDetails.videoId;
      if (id && !seen[id]) {
        seen[id] = true;
        ids.push(id);
      }
    });
    var page = { eligible: 0 };
    stats.inspected += ids.length;
    var accepted = inspect_(
      ids,
      "playlist:haiku-v1:" + source,
      runId + ":page:" + j,
      deadline,
      stats,
      page,
    );
    stats.accepted += accepted;
    signedPost_("/api/collector/progress", {
      source: source,
      inspected: ids.length,
      eligible: page.eligible,
      accepted: accepted,
      exhausted: !response.nextPageToken,
    });
    // Advance only a fully acknowledged page. Failures retain its old token and signed pending batch.
    if (response.nextPageToken) p.setProperty(key, response.nextPageToken);
    else p.deleteProperty(key);
    stats.playlistPages++;
  }
}
// One playlist search per run, aimed by the Worker at the length band furthest behind.
// New playlists join on probation; search failure never undoes harvested pages.
function searchPlaylists_(query, stats, deadline) {
  if (!query || Date.now() >= deadline) return;
  var response;
  try {
    response = youtube_("Search", "snippet", {
      q: query,
      type: "playlist",
      maxResults: 10,
      safeSearch: "strict",
      relevanceLanguage: "en",
      fields: "items(id/playlistId,snippet/title)",
    });
  } catch (e) {
    if (
      String(e.message || e).indexOf(
        "search daily collection budget reached",
      ) >= 0
    )
      stats.searchBudgetReached = true;
    else stats.searchError = String(e.message || e).slice(0, 250);
    return;
  }
  stats.searches++;
  var found = (response.items || [])
    .map(function (item) {
      return {
        id: item.id && item.id.playlistId,
        title: (item.snippet && item.snippet.title) || "",
      };
    })
    .filter(function (f) {
      return /^PL[\w-]{10,80}$/.test(f.id || "");
    });
  if (found.length)
    stats.discovered =
      signedPost_("/api/collector/progress", { discovered: found }).added || 0;
}
function finish_(stats, start) {
  stats.elapsedMs = Date.now() - start;
  var p = PropertiesService.getScriptProperties(),
    day = new Date().toISOString().slice(0, 10);
  ["search", "read"].forEach(function (kind) {
    var value = JSON.parse(p.getProperty("budget:" + kind) || "{}");
    stats[kind === "search" ? "dailySearches" : "dailyReads"] =
      value.day === day ? value.count : 0;
  });
  try {
    signedPost_("/api/collector/health", stats);
  } catch (e) {
    console.error("Health update failed: " + e.message);
  }
}
function collect_(maxPages) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var start = Date.now(),
    deadline = start + C30.deadlineMs,
    runId = Utilities.getUuid(),
    stats = {
      runId: runId,
      ok: false,
      inspected: 0,
      accepted: 0,
      searches: 0,
      playlistPages: 0,
      refreshed: 0,
      filtered: 0,
      profile: C30.profile,
    };
  try {
    requireConfig_();
    var pending = readPending_();
    if (pending) {
      signedPost_("/api/collector/import", pending);
      clearPending_();
    }
    var refreshResponse = signedPost_("/api/collector/refresh", {
        limit: C30.refresh,
      }),
      refresh = refreshResponse.ids || [];
    inspect_(refresh, "refresh", runId, deadline);
    stats.refreshed = refresh.length;
    if (refreshResponse.expansionPaused) {
      stats.ok = true;
      stats.expansionPaused = true;
      return stats;
    }
    var plan = signedPost_("/api/collector/plan", { maxPages: maxPages });
    stats.missing = plan.missing;
    stats.plannedPages = (plan.visits || []).length;
    harvest_(plan.visits || [], stats, runId, deadline);
    searchPlaylists_(plan.query, stats, deadline);
    stats.ok = true;
  } catch (e) {
    stats.error = String(e.message || e).slice(0, 500);
    console.error(stats.error);
  } finally {
    finish_(stats, start);
    lock.releaseLock();
  }
  return stats;
}
// Scheduled every three hours by installCollector.
function collectVideos() {
  return collect_(C30.pagesPerRun);
}
// Manual catch-up: run a few times to close the biggest gaps quickly.
function collectForGaps() {
  return collect_(C30.gapPages);
}
