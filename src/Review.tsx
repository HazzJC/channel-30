import { useEffect, useState } from "react";
import { Player } from "./Player";
import { request } from "./api";
import type { Video } from "../shared/model";
import batch from "./reviewBatch.json";

export function Review() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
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
      <section className="page-heading">
        <span className="eyebrow">CURATED DISCOVERY · {batch.date}</span>
        <h1>
          A fresh batch.
          <br />
          <span>Is this closer?</span>
        </h1>
        <p>
          Thirty new finds from the community meme playlists. Preview them at
          your own pace, then tell us which ones hit or miss.
        </p>
      </section>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p role="status">Loading the review batch…</p>
      ) : video ? (
        <section className="watch-panel review-panel">
          <div className="section-heading">
            <h2>
              Clip {index + 1} of {videos.length}
            </h2>
            <span>{video.duration}s</span>
          </div>
          <Player video={video} privateView />
          <h3>{video.title}</h3>
          <p className="muted">
            {video.creator} · Complete video · {video.duration}s
          </p>
          <div className="surf-controls">
            <button
              className="button outline"
              disabled={index === 0}
              onClick={() => setIndex((i) => i - 1)}
            >
              Previous
            </button>
            <button
              className="button coral"
              disabled={index === videos.length - 1}
              onClick={() => setIndex((i) => i + 1)}
            >
              Next clip
            </button>
          </div>
          <label>
            Jump to a clip{" "}
            <select
              aria-label="Review clip"
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {videos.map((v, i) => (
                <option key={v.id} value={i}>
                  {i + 1}. {v.title} · {v.duration}s
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            {videos.length} of 30 clips currently eligible. Unavailable or stale
            clips are omitted. This preview does not cast a rating.
          </p>
        </section>
      ) : (
        <p>No review clips are currently available.</p>
      )}
    </>
  );
}
