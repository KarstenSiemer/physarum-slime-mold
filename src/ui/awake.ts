/**
 * The computer must not go to sleep while a film is made or the show runs. Not every browser grants it. A browser takes
 * it back when the tab hides, so the page asks again when the tab shows. Gives a function that lets the computer sleep
 * again.
 */
export function stayAwake(): () => void {
  const { wakeLock } = navigator as Partial<Navigator>;
  const over = new AbortController();
  let lock: WakeLockSentinel | undefined;
  const ask = async () => {
    if (document.hidden || !wakeLock) return;
    const got = await wakeLock.request('screen').catch(() => undefined);
    if (over.signal.aborted) void got?.release();
    else lock = got;
  };
  void ask();
  document.addEventListener('visibilitychange', () => void ask(), { signal: over.signal });
  return () => {
    over.abort();
    void lock?.release().catch(() => undefined);
  };
}
