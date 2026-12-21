/**
 * Service worker status: "works offline now" once, and "new version ready" with a
 * Reload button. Nothing reloads by itself, and the banner stays away during a workout.
 */
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from './Button';

/** How often an open app looks for a new version. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** One update check for the whole app, even if the banner mounts again. */
let updateCheck: ReturnType<typeof setInterval> | undefined;

export function UpdateBanner({ isHidden }: { isHidden: boolean }) {
  const {
    needRefresh: [needsRefresh, setNeedsRefresh],
    offlineReady: [isOfflineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      clearInterval(updateCheck);
      updateCheck = setInterval(() => {
        if (navigator.onLine && document.visibilityState === 'visible') void registration.update();
      }, UPDATE_CHECK_MS);
    },
  });

  if (isHidden || (!needsRefresh && !isOfflineReady)) return null;
  if (needsRefresh) {
    return (
      <div className="mb-4 grid gap-3 rounded-2xl bg-ink p-4 text-white">
        <p className="text-lg">A new version of RunBoy is ready. Your plan and check-ins stay as they are.</p>
        <div className="grid grid-cols-[1fr_2fr] gap-3">
          <Button className="border-white/30 bg-ink text-white active:bg-white/10" onClick={() => setNeedsRefresh(false)}>Later</Button>
          <Button variant="primary" onClick={() => updateServiceWorker(true).catch(() => setNeedsRefresh(false))}>Reload</Button>
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOfflineReady(false)}
      className="mb-4 block w-full rounded-2xl bg-ink px-4 py-3 text-left text-lg text-white"
    >
      RunBoy now works offline. <span className="text-white/60">Tap to hide.</span>
    </button>
  );
}
