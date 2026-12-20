/**
 * Development-only clock for the app: the same surface createApp uses (now, setTimeout, clearTimeout) plus pause/resume. While
 * paused, time stands still and timers wait; on resume each keeps the time it had left, so a solo round picks up where it was.
 */
export function createPausableClock(win) {
  const real = () => win.performance.now();
  let pausedAt = null, offset = 0, sequence = 0;
  const timers = new Map();
  const now = () => (pausedAt ?? real()) - offset;
  const arm = (id, timer) => { timer.handle = win.setTimeout(() => { timers.delete(id); timer.fn(); }, Math.max(0, timer.due - now())); };
  return {
    now,
    /** A requestAnimationFrame timestamp in this clock's time. */
    frameTime: t => t - offset,
    setTimeout(fn, delay = 0) {
      const id = ++sequence, timer = { fn, due: now() + Math.max(0, delay), handle: undefined };
      timers.set(id, timer);
      if (pausedAt === null) arm(id, timer);
      return id;
    },
    clearTimeout(id) { const timer = timers.get(id); if (!timer) return; win.clearTimeout(timer.handle); timers.delete(id); },
    get paused() { return pausedAt !== null; },
    pause() { if (pausedAt !== null) return; pausedAt = real(); for (const timer of timers.values()) win.clearTimeout(timer.handle); },
    resume() { if (pausedAt === null) return; offset += real() - pausedAt; pausedAt = null; for (const [id, timer] of timers) arm(id, timer); },
  };
}
