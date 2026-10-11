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
  sessionStorage.clear();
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
it("qualifies halfway through a 30s clip without receiving YouTube's ended event and leaves the rest playing", async () => {
  const ready = vi.fn();
  await render({ startAt: 100000, onEnded: ready });
  await enable();
  act(() => options.events.onStateChange({ data: 1 }));
  position = 14.9;
  act(() => vi.advanceTimersByTime(14900));
  expect(ready).not.toHaveBeenCalled();
  position = 15;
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
  act(() => vi.advanceTimersByTime(17900));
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
it("switches itself on after an earlier tap, and a late viewer jumps to the room's moment", async () => {
  const seek = vi.fn();
  (window as any).YT.Player.prototype.seekTo = seek;
  sessionStorage.setItem("cc:player", "1");
  await render({ startAt: 95000 });
  expect(mount.querySelector(".enable-screen")).toBeNull();
  act(() => vi.advanceTimersByTime(10));
  expect(played).not.toHaveBeenCalled();
  act(() => options.events.onReady({ target: {} }));
  expect(seek).toHaveBeenCalledWith(expect.closeTo(5, 1), true);
  expect(played).toHaveBeenCalledTimes(1);
});
it("keeps playing muted when the browser blocks sound, and offers a tap for sound", async () => {
  const mute = vi.fn(),
    unMute = vi.fn();
  Object.assign((window as any).YT.Player.prototype, { mute, unMute });
  await render({ startAt: 101000 });
  await enable();
  act(() => vi.advanceTimersByTime(1000));
  act(() => options.events.onAutoplayBlocked());
  expect(mute).toHaveBeenCalled();
  expect(played).toHaveBeenCalledTimes(2);
  const chip = mount.querySelector(".sound-chip") as HTMLButtonElement;
  expect(chip.textContent).toContain("Tap for sound");
  act(() => chip.click());
  expect(unMute).toHaveBeenCalled();
  expect(mount.querySelector(".sound-chip")).toBeNull();
});
it("quietly catches a drifting viewer up, then hands over a resync button", async () => {
  const seek = vi.fn();
  Object.assign((window as any).YT.Player.prototype, {
    seekTo: seek,
    getPlayerState: () => 1,
  });
  await render({ startAt: 100000 });
  await enable();
  for (let i = 0; i < 4; i++) {
    position = 0;
    act(() => vi.advanceTimersByTime(1000));
  }
  // Seconds 2–4 each auto-seek; after that the viewer gets the button instead.
  expect(seek).toHaveBeenCalledTimes(3);
  act(() => vi.advanceTimersByTime(1000));
  expect(mount.querySelector(".resync")).not.toBeNull();
});
it("loads each new clip into the same player with sound back on after a forced mute", async () => {
  const cue = vi.fn(),
    unMute = vi.fn(),
    mute = vi.fn();
  let muted = false;
  Object.assign((window as any).YT.Player.prototype, {
    cueVideoById: cue,
    unMute: () => {
      muted = false;
      unMute();
    },
    mute: () => {
      muted = true;
      mute();
    },
    isMuted: () => muted,
  });
  await render({ startAt: 101000, roundId: "r1" });
  await enable();
  act(() => options.events.onAutoplayBlocked());
  expect(muted).toBe(true);
  await render({
    video: { ...video, id: "zyxwvutsrqp" },
    startAt: 120000,
    roundId: "r2",
  });
  expect(destroyed).not.toHaveBeenCalled();
  expect(cue).toHaveBeenCalledWith("zyxwvutsrqp");
  expect(muted).toBe(false);
  expect(mount.querySelector(".sound-chip")).toBeNull();
});
it("keeps a mute the viewer chose themselves when the channel changes", async () => {
  let muted = false;
  Object.assign((window as any).YT.Player.prototype, {
    cueVideoById: vi.fn(),
    unMute: () => (muted = false),
    isMuted: () => muted,
  });
  await render({ startAt: 101000, roundId: "r1" });
  await enable();
  muted = true; // pressed mute in YouTube's own controls
  await render({
    video: { ...video, id: "zyxwvutsrqp" },
    startAt: 120000,
    roundId: "r2",
  });
  expect(muted).toBe(true);
});
