/**
 * Where the playhead is. Live: an audio element's position. Capture (`?capture`): a time the
 * video recorder sets frame by frame (`window.__articurig.time`), so frames and sound line up
 * exactly however slowly each frame draws.
 */
export interface Clock {
  time(): number;
  readonly playing: boolean;
  /** bumps on a seek, so the heads drop their airflow history */
  readonly epoch: number;
}

export interface CaptureHandle {
  time: number;
  playing: boolean;
  epoch: number;
  ready: boolean;
  scene?: string;
}

declare global {
  interface Window {
    __articurig?: CaptureHandle;
  }
}

export const capturing = new URLSearchParams(location.search).has("capture");

export function captureClock(): Clock {
  const h = (window.__articurig ??= { time: 0, playing: true, epoch: 0, ready: false });
  return {
    time: () => h.time,
    get playing() {
      return h.playing;
    },
    get epoch() {
      return h.epoch;
    },
  };
}

/** A clock that just runs (views with no sound). */
export class WallClock implements Clock {
  readonly epoch = 0;
  readonly playing = true;
  private readonly start = performance.now();
  time(): number {
    return (performance.now() - this.start) / 1000;
  }
}

export class AudioClock implements Clock {
  epoch = 0;
  constructor(readonly el: HTMLAudioElement) {
    el.addEventListener("seeking", () => this.epoch++);
  }
  time(): number {
    return this.el.currentTime;
  }
  get playing(): boolean {
    return !this.el.paused && !this.el.ended;
  }
}
