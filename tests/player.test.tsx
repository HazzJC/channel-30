// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { Player } from "../src/Player";
import type { Video } from "../shared/model";

let root: Root, mount: HTMLDivElement, position: number, options: any;
const played = vi.fn(),
  destroyed = vi.fn();
const video: Video = {
  id: "abcdefghijk",
  title: "Clip",
  creator: "Creator",
  thumbnail: "",
  duration: 30,
  bucket: 30,
  language: "en",
  source: "test",
  validatedAt: 0,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100000);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  position = 0;
  played.mockClear();
  destroyed.mockClear();
  (window as any).YT = {
    Player: class {
      constructor(_element: HTMLElement, config: any) {
        options = config;
      }
      getCurrentTime() {
        return position;
      }
      playVideo() {
        played();
      }
      destroy() {
        destroyed();
      }
    },
  };
  mount = document.createElement("div");
  document.body.appendChild(mount);
  root = createRoot(mount);
});
afterEach(() => {
  act(() => root.unmount());
  mount.remove();
  vi.useRealTimers();
  delete (window as any).YT;
});
async function render(props: any) {
  await act(async () => root.render(<Player video={video} {...props} />));
}
async function enable() {
  await act(async () => {
    (mount.querySelector(".enable-screen button") as HTMLButtonElement).click();
  });
  act(() => options.events.onReady());
}
it("qualifies at 27/30s without receiving YouTube's ended event and leaves the outro playing", async () => {
  const ready = vi.fn();
  await render({ startAt: 100000, onEnded: ready });
  await enable();
  act(() => options.events.onStateChange({ data: 1 }));
  position = 26.9;
  act(() => vi.advanceTimersByTime(26900));
  expect(ready).not.toHaveBeenCalled();
  position = 27;
  act(() => vi.advanceTimersByTime(100));
  expect(ready).toHaveBeenCalledTimes(1);
  expect(mount.textContent).toContain("Viewing threshold reached");
  position = 30;
  act(() => vi.advanceTimersByTime(3000));
  expect(ready).toHaveBeenCalledTimes(1);
});
it("does not qualify a buffered video just because the room clock has elapsed", async () => {
  const ready = vi.fn();
  await render({ startAt: 100000, onEnded: ready });
  await enable();
  position = 4;
  act(() => vi.advanceTimersByTime(40000));
  expect(ready).not.toHaveBeenCalled();
});
it("ignores manual playback before a shared round starts, then waits for the server threshold", async () => {
  const ready = vi.fn();
  await render({ onEnded: ready });
  await enable();
  position = 29;
  act(() => vi.advanceTimersByTime(100));
  expect(ready).not.toHaveBeenCalled();
  const startAt = Date.now() + 3000;
  await render({ onEnded: ready, startAt });
  act(() => vi.advanceTimersByTime(29900));
  expect(ready).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(100));
  expect(ready).toHaveBeenCalledTimes(1);
});
it("accepts the natural end of a two-second clip when the provider reports a slightly shorter final position", async () => {
  const ready = vi.fn();
  await render({
    video: { ...video, duration: 2, bucket: 2 },
    startAt: 100000,
    onEnded: ready,
  });
  await enable();
  position = 1.98;
  act(() => options.events.onStateChange({ data: 0 }));
  act(() => vi.advanceTimersByTime(2000));
  expect(ready).toHaveBeenCalledTimes(1);
});
