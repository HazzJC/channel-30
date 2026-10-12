import { useEffect, useState, type CSSProperties } from "react";
import { OWNER_HINT } from "./Arrivals";
import {
  ArrowUpRight,
  Check,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { API, request } from "./api";
import { Player } from "./Player";
import type { Video } from "../shared/model";

const REASONS = ["Not funny", "Off-taste", "Broken", "Duplicate"];
const compact = new Intl.NumberFormat("en", { notation: "compact" });
type Row = Video & {
  added_at: number;
  retired_reason?: string;
  likes?: number;
};
type Source = {
  id: string;
  label?: string;
  origin: string;
  status: string;
  status_reason?: string;
  clips: number;
  short: number;
  long: number;
  inspected: number;
  accepted: number;
  avg_views?: number;
  ratings?: number;
  average?: number;
};

export function Admin() {
  const [data, setData] = useState<any>(),
    [error, setError] = useState(""),
    [source, setSource] = useState("");
  async function load() {
    try {
      setData(await request("/api/admin"));
      setError("");
      // Lets New arrivals show Keep/Remove without probing for everyone else.
      try {
        localStorage.setItem(OWNER_HINT, "1");
      } catch {
        /* owner controls just stay hidden */
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const labels = new Map<string, string>(
    (data?.sources || []).map((s: Source) => [s.id, s.label || s.id]),
  );
  return (
    <>
      <section className="page-heading">
        <div>
          <span className="sticker-tag teal">
            <ShieldCheck size={15} /> COLLECTION & MODERATION
          </span>
          <h1>Behind the scenes.</h1>
          <p>
            Gap-targeted collection, automatic quality gates, and one-click
            curation.
          </p>
        </div>
      </section>
      {error ? (
        <div className="error" role="alert">
          <p>{error}</p>
          <a
            className="button outline small"
            href={`${API}/api/admin`}
            target="_blank"
            rel="noreferrer"
          >
            Sign in to administration
          </a>{" "}
          <button className="button outline small" onClick={load}>
            Refresh
          </button>
        </div>
      ) : null}
      {data ? (
        <>
          <Coverage
            rows={data.coverage}
            target={data.target}
            health={data.health}
          />
          <Curate
            source={source}
            onSource={setSource}
            labels={labels}
            sources={data.sources}
          />
          <Sources
            rows={data.sources}
            onChange={load}
            onBrowse={(id) => {
              setSource(id);
              document
                .querySelector(".curate")
                ?.scrollIntoView({ block: "start" });
            }}
          />
          <Health data={data} onRefresh={load} />
          <Reports reports={data.reports} onChange={load} />
        </>
      ) : null}
    </>
  );
}

function Coverage({
  rows,
  target,
  health,
}: {
  rows: { bucket: number; count: number; added: number }[];
  target: number;
  health: any;
}) {
  const missing = rows.reduce((a, r) => a + Math.max(0, target - r.count), 0),
    top = Math.max(target * 1.25, ...rows.map((r) => r.count));
  return (
    <section className="coverage-panel">
      <div className="section-heading">
        <h2>Clips per length</h2>
        <span>
          TARGET {target} EACH · {missing ? `${missing} TO GO` : "ALL COVERED"}
        </span>
      </div>
      <div
        className="coverage-chart"
        style={{ "--target-fraction": target / top } as CSSProperties}
        role="list"
        aria-label={`Clips per length against a target of ${target}`}
      >
        {rows.map((r) => {
          const state =
            r.count >= target ? "met" : r.added ? "growing" : "stalled";
          return (
            <div
              key={r.bucket}
              role="listitem"
              className={`coverage-bar ${state}`}
              title={`${r.bucket}s: ${r.count} clips, +${r.added} this week`}
            >
              <span className="bar-count">{r.count}</span>
              <i style={{ height: `${(r.count / top) * 100}%` }} />
              <b>{r.bucket}</b>
              <small>{r.added ? `+${r.added}` : ""}</small>
            </div>
          );
        })}
      </div>
      <p className="coverage-legend">
        <span className="key met" /> Target met <span className="key growing" />{" "}
        Growing this week <span className="key stalled" /> No new clips this
        week (may be supply-limited)
        {health?.missing !== undefined
          ? ` · Last collector run planned ${health.plannedPages ?? 0} pages`
          : ""}
      </p>
    </section>
  );
}

function Curate({
  source,
  onSource,
  labels,
  sources,
}: {
  source: string;
  onSource: (id: string) => void;
  labels: Map<string, string>;
  sources: Source[];
}) {
  const [bucket, setBucket] = useState(""),
    [status, setStatus] = useState("live"),
    [sort, setSort] = useState("newest"),
    [videos, setVideos] = useState<Row[]>([]),
    [more, setMore] = useState(false),
    [offset, setOffset] = useState(0),
    [picked, setPicked] = useState<Set<string>>(new Set()),
    [preview, setPreview] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function fetchPage(from: number) {
    const q = new URLSearchParams({
      sort,
      status: status === "retired" ? "retired" : "live",
      offset: String(from),
      ...(bucket ? { bucket } : {}),
      ...(source ? { source } : {}),
    });
    const r = await request<{ videos: Row[]; more: boolean }>(
      `/api/admin/videos?${q}`,
    );
    setVideos((v) => (from ? [...v, ...r.videos] : r.videos));
    setMore(r.more);
    setOffset(from + r.videos.length);
  }
  useEffect(() => {
    setPicked(new Set());
    setPreview(undefined);
    fetchPage(0).catch((e) => setMessage(e.message));
  }, [bucket, status, sort, source]);
  async function remove(ids: string[], reason: string) {
    setBusy(true);
    try {
      await request("/api/admin/block", { videoIds: ids, reason });
      setVideos((v) => v.filter((x) => !ids.includes(x.id)));
      setPicked(new Set());
      if (preview && ids.includes(preview.id)) setPreview(undefined);
      setMessage(
        `Removed ${ids.length} clip${ids.length === 1 ? "" : "s"}: ${reason}.`,
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function restore(id: string) {
    await request("/api/admin/restore", { videoId: id });
    setVideos((v) => v.filter((x) => x.id !== id));
    setMessage("Restored to the catalogue.");
  }
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  return (
    <section className="curate">
      <div className="section-heading">
        <h2>Curate the catalogue</h2>
        <span>REMOVE ANYTHING THAT DOESN’T BELONG</span>
      </div>
      <div className="curate-filters">
        <label>
          Length
          <select value={bucket} onChange={(e) => setBucket(e.target.value)}>
            <option value="">All lengths</option>
            {Array.from({ length: 30 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}s
              </option>
            ))}
          </select>
        </label>
        <label>
          Source
          <select value={source} onChange={(e) => onSource(e.target.value)}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label || s.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Show
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="live">Live clips</option>
            <option value="retired">Automatically retired</option>
          </select>
        </label>
        <label>
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="lowest">Lowest rated</option>
            <option value="views">Fewest views</option>
          </select>
        </label>
      </div>
      {message ? (
        <p className="inline-message" role="status">
          {message}
        </p>
      ) : null}
      {picked.size ? (
        <div className="bulk-bar">
          <strong>{picked.size} selected</strong>
          {REASONS.map((r) => (
            <button
              key={r}
              className="reason-chip"
              disabled={busy}
              onClick={() => {
                if (confirm(`Remove ${picked.size} clips as “${r}”?`))
                  void remove([...picked], r);
              }}
            >
              <Trash2 size={14} /> {r}
            </button>
          ))}
          <button className="text-button" onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      ) : null}
      {preview ? (
        <div className="curate-preview">
          <button
            className="close"
            onClick={() => setPreview(undefined)}
            aria-label="Close preview"
          >
            <X />
          </button>
          <Player video={preview} privateView />
          <div className="curate-preview-info">
            <h3>{preview.title}</h3>
            <p>
              {preview.creator} · {preview.duration}s ·{" "}
              {labels.get(sourceOf(preview.source)) || preview.source}
            </p>
            {status === "retired" ? (
              <button
                className="button small"
                onClick={() => restore(preview.id)}
              >
                <RotateCcw size={15} /> Restore
              </button>
            ) : (
              <div className="reason-row">
                <span>Remove as:</span>
                {REASONS.map((r) => (
                  <button
                    key={r}
                    className="reason-chip"
                    disabled={busy}
                    onClick={() => remove([preview.id], r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
      <div className="curate-grid">
        {videos.map((v) => (
          <article
            key={v.id}
            className={`curate-card ${picked.has(v.id) ? "picked" : ""} ${preview?.id === v.id ? "previewing" : ""}`}
          >
            <button
              className="curate-thumb"
              onClick={() => setPreview(v)}
              aria-label={`Preview ${v.title}`}
            >
              {v.thumbnail ? (
                <img src={v.thumbnail} alt="" loading="lazy" />
              ) : null}
              <b>{Math.round(v.duration)}s</b>
            </button>
            <label className="curate-pick">
              <input
                type="checkbox"
                checked={picked.has(v.id)}
                onChange={() => toggle(v.id)}
                aria-label={`Select ${v.title}`}
              />
            </label>
            <strong title={v.title}>{v.title}</strong>
            <small>{v.creator}</small>
            <div className="curate-meta">
              <span>
                {v.views != null ? `${compact.format(v.views)} views` : "—"}
              </span>
              <span>
                <Star size={12} />
                {v.count
                  ? `${Number(v.average).toFixed(1)} (${v.count})`
                  : "unrated"}
              </span>
            </div>
            {v.retired_reason ? (
              <span className="status-chip">{v.retired_reason}</span>
            ) : null}
          </article>
        ))}
      </div>
      {!videos.length ? <p className="empty-note">Nothing here.</p> : null}
      {more ? (
        <button
          className="button outline small"
          onClick={() => fetchPage(offset)}
        >
          Load more
        </button>
      ) : null}
    </section>
  );
}
const sourceOf = (s: string) => s.replace(/^playlist:haiku-v1:/, "");

function Sources({
  rows,
  onChange,
  onBrowse,
}: {
  rows: Source[];
  onChange: () => void;
  onBrowse: (id: string) => void;
}) {
  async function act(id: string, action: "retire" | "activate") {
    if (
      action === "retire" &&
      !confirm("Retire this source? Its clips leave games until reactivated.")
    )
      return;
    await request("/api/admin/source", { id, action });
    onChange();
  }
  return (
    <section className="sources-panel">
      <div className="section-heading">
        <h2>Sources</h2>
        <span>FOUND, SCORED AND PROMOTED AUTOMATICALLY</span>
      </div>
      <div className="source-table" role="table">
        <div className="source-row head" role="row">
          <span>Source</span>
          <span>Status</span>
          <span>Clips</span>
          <span>1–4s / 24–30s</span>
          <span>Fill rate</span>
          <span>Avg views</span>
          <span>Rating</span>
          <span />
        </div>
        {rows.map((s) => (
          <div className="source-row" role="row" key={s.id}>
            <span className="source-name">
              <a
                href={`https://www.youtube.com/playlist?list=${s.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {s.label || s.id} <ArrowUpRight size={12} />
              </a>
              <small>{s.origin}</small>
            </span>
            <span>
              <span className={`source-status ${s.status}`}>
                {s.status === "active" ? <Check size={12} /> : null}
                {s.status}
              </span>
              {s.status_reason ? <small> {s.status_reason}</small> : null}
            </span>
            <span>{s.clips}</span>
            <span>
              {s.short} / {s.long}
            </span>
            <span>
              {s.inspected
                ? `${Math.round((s.accepted / s.inspected) * 100)}%`
                : "—"}
            </span>
            <span>{s.avg_views ? compact.format(s.avg_views) : "—"}</span>
            <span>{s.ratings ? `${s.average} (${s.ratings})` : "—"}</span>
            <span className="source-actions">
              <button className="text-button" onClick={() => onBrowse(s.id)}>
                Browse
              </button>
              {s.status === "retired" ? (
                <button
                  className="text-button"
                  onClick={() => act(s.id, "activate")}
                >
                  Reactivate
                </button>
              ) : (
                <button
                  className="text-button danger"
                  onClick={() => act(s.id, "retire")}
                >
                  Retire
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Health({ data, onRefresh }: { data: any; onRefresh: () => void }) {
  const h = data.health;
  return (
    <div className="admin-health">
      <h2>Collector health</h2>
      {h ? (
        <>
          <strong>
            {h.ok ? "Last run succeeded" : "Last run needs attention"}
          </strong>
          <p>{new Date(h.at).toLocaleString()}</p>
          <p>
            {h.playlistPages || 0} of {h.plannedPages ?? "?"} planned pages read
            · {h.searches || 0} playlist searches
            {h.discovered ? ` · ${h.discovered} new sources on trial` : ""}
            {h.unavailablePlaylists?.length
              ? ` · ${h.unavailablePlaylists.length} sources unavailable`
              : ""}
          </p>
          {h.searchError ? (
            <p>Playlist search needs attention: {h.searchError}</p>
          ) : null}
          {h.searchBudgetReached ? (
            <p>
              Search budget reached. Planned pages and refreshes continue within
              their own limits.
            </p>
          ) : null}
          <p>
            Last successful collection:{" "}
            {data.lastSuccess
              ? new Date(data.lastSuccess.at).toLocaleString()
              : "None recorded"}
          </p>
          <p>
            Daily collector budget: {h.dailySearches || 0}/20 searches ·{" "}
            {h.dailyReads || 0}/2,000 general reads · popularity floor{" "}
            {compact.format(data.quality.minViews)} views,{" "}
            {(data.quality.minLikeRatio * 100).toFixed(1)}% likes
          </p>
          <div className="health-stats">
            <span>
              <b>{h.inspected || 0}</b> inspected
            </span>
            <span>
              <b>{h.accepted || 0}</b> accepted / refreshed
            </span>
            <span>
              <b>{h.refreshed || 0}</b> scheduled refreshes
            </span>
            <span>
              <b>{Math.round((h.elapsedMs || 0) / 1000)}s</b> runtime
            </span>
          </div>
          {h.error ? <p className="error">{h.error}</p> : null}
        </>
      ) : (
        <p>
          No collector run yet. Install the Apps Script collector and run it
          once.
        </p>
      )}
      <button className="button outline small" onClick={onRefresh}>
        Refresh
      </button>
      <RoomStorage stats={data.storage} onDone={onRefresh} />
    </div>
  );
}

// Rooms keep their state in Durable Objects, whose free tier allows 100,000 writes
// a day. Finished rooms tidy themselves up; this runs the same sweep on demand.
function RoomStorage({
  stats,
  onDone,
}: {
  stats?: { roomsTracked: number; roomsToday: number; roomCap: number };
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState("");
  if (!stats) return null;
  return (
    <div className="room-storage">
      <h3>Room storage</h3>
      <p>
        {stats.roomsToday}/{stats.roomCap} rooms created in the last day ·{" "}
        {stats.roomsTracked} rooms stored. Empty rooms close two hours after
        everyone leaves and delete their storage overnight.
      </p>
      <button
        className="button outline small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await request<{
              checked: number;
              removed: number;
              kept: number;
            }>("/api/admin/sweep", {});
            setResult(
              `Checked ${r.checked} older rooms: ${r.removed} cleared, ${r.kept} still open.`,
            );
            onDone();
          } catch (e) {
            setResult((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Tidying…" : "Tidy room storage"}
      </button>
      {result ? <p role="status">{result}</p> : null}
    </div>
  );
}

function Reports({
  reports,
  onChange,
}: {
  reports: any[];
  onChange: () => void;
}) {
  return (
    <section className="reports">
      <h2>Open reports</h2>
      {!reports.length ? (
        <p>No open reports.</p>
      ) : (
        reports.map((r) => (
          <div key={r.id}>
            <strong>{r.video_id}</strong>
            <p>{r.reason}</p>
            <button
              className="button small"
              onClick={async () => {
                await request("/api/admin/block", {
                  videoId: r.video_id,
                  reason: r.reason,
                });
                onChange();
              }}
            >
              Remove & block video
            </button>
            <button
              className="text-button"
              onClick={async () => {
                await request("/api/admin/resolve", { id: r.id });
                onChange();
              }}
            >
              Dismiss report
            </button>
          </div>
        ))
      )}
    </section>
  );
}
