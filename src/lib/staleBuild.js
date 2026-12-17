// After a deploy, a tab opened earlier still runs the old build. When it loads a part of the app on demand (a lazy
// page or component), that file no longer exists and the import fails. Reloading once fetches the new build.
const KEY = 'cp:stale-reload';
const STALE = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Unable to preload CSS/i;

export const isStaleBuildError = (e) => STALE.test(String(e?.message ?? e ?? ''));

/** Reload once per minute at most (a real outage must not cause a reload loop). Returns true when reloading. */
export function reloadForNewBuild(win = window) {
  try {
    const last = Number(win.sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    win.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage blocked: still reload, the browser's own cache makes a loop unlikely.
  }
  win.location.reload();
  return true;
}
