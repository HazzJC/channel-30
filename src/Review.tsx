import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ListVideo } from "lucide-react";
import { Player } from "./Player";
import { request } from "./api";
import type { Video } from "../shared/model";
import batch from "./reviewBatch.json";
import { revealPlayer } from "./presentation";

export function Review() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const stage = useRef<HTMLElement>(null);
  function choose(next: number) {
    setIndex(next);
    revealPlayer(stage.current);
  }
  useEffect(() => {
    let cancelled = false;
    if (!batch.ids.length) {
      setLoading(false);
      return;
    }
    request<{ videos: Video[] }>(
      `/api/catalogue?limit=30&ids=${batch.ids.join(",")}`,
    )
      .then((result) => {
        if (!cancelled)
          setVideos(
            batch.ids.flatMap((id) =>
              result.videos.filter((video) => video.id === id),
            ),
          );
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const video = videos[index];
  return (
    <>
      <section className="page-heading review-heading">
        <div>
          <span className="sticker-tag teal">FRESH BATCH · {batch.date}</span>
          <h1>
            A fresh batch.
            <br />
            <span className="pop teal">Is this closer?</span>
          </h1>
          <p>
            Thirty new finds from the community meme playlists. Preview them at
            your own pace, then tell us which ones hit or miss.
          </p>
        </div>
      </section>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p role="status">Loading the review batch…</p>
      ) : video ? (
        <div className="review-layout">
          <section className="watch-panel review-panel" ref={stage}>
            <div className="review-transport">
              <div className="section-heading">
                <h2>
                  Clip {index + 1} of {videos.length}
                </h2>
                <span>PRIVATE VIEWING</span>
              </div>
              <div className="transport-buttons">
                <button
                  className="button outline small"
                  disabled={index === 0}
                  onClick={() => choose(index - 1)}
                >
                  <ChevronLeft size={16} /> Previous
                </button>
                <button
                  className="button coral small"
                  disabled={index === videos.length - 1}
                  onClick={() => choose(index + 1)}
                >
                  Next clip <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <Player video={video} privateView />
            <h3>{video.title}</h3>
            <p className="muted">
              {video.creator} · Complete video · {video.duration}s
            </p>
            <label>
              Jump to a clip{" "}
              <select
                aria-label="Review clip"
                value={index}
                onChange={(e) => choose(Number(e.target.value))}
              >
                {videos.map((v, i) => (
                  <option key={v.id} value={i}>
                    {i + 1}. {v.title} · {v.duration}s
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">
              {videos.length} of 30 clips currently eligible. Unavailable or
              stale clips are omitted. This preview does not cast a rating.
            </p>
          </section>
          <aside className="preview-stack" aria-label="Review batch queue">
            <div className="stack-heading">
              <ListVideo size={19} />
              <h2>The preview stack</h2>
              <span>{videos.length}</span>
            </div>
            <p>Pull up a tape. Find your kind of funny.</p>
            <div className="stack-list">
              {videos.map((v, i) => (
                <button
                  key={v.id}
                  aria-pressed={index === i}
                  onClick={() => choose(i)}
                >
                  <span className="stack-number">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <strong>{v.title}</strong>
                  <small>{v.duration}s</small>
                </button>
              ))}
            </div>
            <div className="stack-footer">
              <i className="online-dot" /> {index + 1} / {videos.length} NOW
              SHOWING
            </div>
          </aside>
        </div>
      ) : (
        <p>No review clips are currently available.</p>
      )}
    </>
  );
}
