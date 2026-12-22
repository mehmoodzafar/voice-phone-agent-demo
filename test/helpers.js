// A clock the tests can move by hand.
export function fakeClock() {
  let t = 0; let id = 0; const jobs = new Map();
  return {
    now: () => t, set: (f, ms) => { jobs.set(++id, { f, at: t + ms }); return id; }, clear: (k) => jobs.delete(k), pending: () => jobs.size,
    tick(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        t = next[1].at; jobs.delete(next[0]); next[1].f();
      }
      t = end;
    },
  };
}
