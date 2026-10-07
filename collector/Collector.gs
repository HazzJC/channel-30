/* Channel 30: scheduled metadata collection only. No video downloads or AI processing. */
var C30 = {
  searches: 5,
  playlistPages: 5,
  candidates: 500,
  refresh: 250,
  deadlineMs: 240000,
  importSize: 5, // Smaller live batches give the free Worker's 10ms CPU budget more headroom.
  dailySearches: 20,
  dailyReads: 2000,
  // Public upload playlists from surreal animation and absurdist micro-comedy creators.
  // Duration/status checks still apply to every entry; these are sources, not endorsements.
  playlists: ["UUYBP_TtboAYP28U3ZVNM9Ig", "UUzNZlJzmjomyl00ewlxHqOA", "UUUzzFuijK8WH4zdbVu33BvA", "UUe_ijwgvhtHQwQ55vsXDY8w", "UUq6aw03lNILzV96UvEAASfQ", "UUGbAYkJw4Xf_DWtRLpEqm6g"],
  queries: [
    "surreal shitpost",
    "obscure meme",
    "absurdist meme",
    "low context meme",
    "surreal animation meme",
    "esoteric meme",
    "nonsense shitpost",
    "experimental comedy animation",
    "weird internet artifact meme",
    "absurdist comedy clip",
    "surreal video edit",
    "obscure shitpost",
  ],
};
// One-time preference migration: old broad playlists cannot silently keep feeding the app.
// Leaves credentials, the trigger, pending imports and daily quota counters untouched.
function configureAbsurdistDiscovery() {
  var p = requireConfig_(), migrating = p.getProperty("DISCOVERY_PROFILE") !== "absurdist-v1";
  p.setProperty("DISCOVERY_PROFILE", "absurdist-v1");
  p.setProperty("PLAYLIST_IDS", JSON.stringify(C30.playlists));
  if (migrating) {
    p.setProperty("rotation", "0");
    p.setProperty("playlistCursor", "0");
  }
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
  ScriptApp.newTrigger("collectVideos").timeBased().everyHours(6).create();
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
function youtube_(resource, part, options) {
  budget_(resource === "Search" ? "search" : "read");
  return YouTube[resource].list(part, options);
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
function inspect_(ids, source, runId, deadline) {
  var accepted = 0;
  for (var i = 0; i < ids.length; i += 50) {
    if (Date.now() > deadline) throw new Error("Execution budget reached.");
    var batch = ids.slice(i, i + 50),
      response = youtube_(
        "Videos",
        "snippet,contentDetails,status,liveStreamingDetails",
        {
          id: batch.join(","),
          fields:
            "items(id,snippet(title,channelTitle,defaultAudioLanguage,defaultLanguage,liveBroadcastContent),contentDetails(duration,contentRating),status(privacyStatus,embeddable,madeForKids),liveStreamingDetails)",
        },
      ),
      items = response.items || [];
    var found = {};
    items.forEach(function (v) {
      found[v.id] = true;
    });
    accepted += importItems_(
      items,
      batch.filter(function (id) {
        return !found[id];
      }),
      source,
      runId + ":" + i,
      deadline,
    );
  }
  return accepted;
}
function collectVideos() {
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
      profile: "absurdist-v1",
    };
  try {
    var p = requireConfig_(),
      pending = readPending_();
    if (pending) {
      signedPost_("/api/collector/import", pending);
      clearPending_();
    }
    // Refresh first so reaching a discovery cap never strands existing metadata.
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
    var ids = [],
      seen = {},
      rotation = Number(p.getProperty("rotation") || 0);
    function add(id) {
      if (id && !seen[id] && ids.length < C30.candidates) {
        seen[id] = true;
        ids.push(id);
      }
    }
    for (var q = 0; q < C30.searches && Date.now() < deadline; q++) {
      var offset = rotation + q,
        params = {
          q: C30.queries[offset % C30.queries.length] + " -compilation -animals -pets -brainrot -skibidi -\"vine boom\" -\"sound effect\"",
          type: "video",
          videoDuration: "short",
          videoEmbeddable: "true",
          safeSearch: "strict",
          relevanceLanguage: "en",
          maxResults: 50,
          order: ["relevance", "date", "relevance"][offset % 3],
          fields: "items(id/videoId)",
        };
      // Rotate broad and recent date windows; relevanceLanguage is a preference, not a guarantee.
      if (offset % 4 === 3)
        params.publishedAfter = new Date(
          start - [7, 30, 365][offset % 3] * 86400000,
        ).toISOString();
      var response;
      try {
        response = youtube_("Search", "snippet", params);
      } catch (e) {
        if (String(e.message || e).indexOf("search daily collection budget reached") >= 0) {
          stats.searchBudgetReached = true;
          break; // Still inspect candidates already found and harvest configured playlists.
        }
        throw e;
      }
      (response.items || []).forEach(function (item) {
        add(item.id.videoId);
      });
      stats.searches++;
    }
    p.setProperty("rotation", String(rotation + stats.searches));
    var playlists = p.getProperty("DISCOVERY_PROFILE") === "absurdist-v1" ? JSON.parse(p.getProperty("PLAYLIST_IDS") || "[]") : [],
      cursor = Number(p.getProperty("playlistCursor") || 0),
      updates = [];
    if (!Array.isArray(playlists))
      throw new Error("PLAYLIST_IDS must be a JSON array.");
    for (
      var j = 0;
      j < Math.min(C30.playlistPages, playlists.length) &&
      Date.now() < deadline;
      j++
    ) {
      var playlist = String(playlists[(cursor + j) % playlists.length]),
        key = "page:" + playlist,
        params2 = {
          playlistId: playlist,
          maxResults: 50,
          fields: "nextPageToken,items(contentDetails/videoId)",
        };
      var page = p.getProperty(key);
      if (page) params2.pageToken = page;
      try {
        var response2 = youtube_("PlaylistItems", "contentDetails", params2);
        (response2.items || []).forEach(function (item) {
          add(item.contentDetails.videoId);
        });
        updates.push({ key: key, value: response2.nextPageToken || "" });
        stats.playlistPages++;
      } catch (e) {
        p.deleteProperty(key);
        throw e;
      }
    }
    stats.inspected = ids.length;
    stats.accepted = inspect_(ids, "automatic:absurdist-v1", runId, deadline);
    // Advance playlist cursors only after all relevant imports were acknowledged.
    updates.forEach(function (u) {
      if (u.value) p.setProperty(u.key, u.value);
      else p.deleteProperty(u.key);
    });
    p.setProperty("playlistCursor", String(cursor + C30.playlistPages));
    stats.ok = true;
  } catch (e) {
    stats.error = String(e.message || e).slice(0, 500);
    console.error(stats.error);
  } finally {
    stats.elapsedMs = Date.now() - start;
    var properties = PropertiesService.getScriptProperties(),
      day = new Date().toISOString().slice(0, 10);
    ["search", "read"].forEach(function (kind) {
      var budget = JSON.parse(properties.getProperty("budget:" + kind) || "{}");
      stats[kind === "search" ? "dailySearches" : "dailyReads"] =
        budget.day === day ? budget.count : 0;
    });
    try {
      signedPost_("/api/collector/health", stats);
    } catch (e) {
      console.error("Health update failed: " + e.message);
    }
    lock.releaseLock();
  }
  return stats;
}
