/**
 * Ask the browser to keep RunBoy's data (IndexedDB) even when the phone runs low on space.
 * Without this the data is "best effort" and the browser may clear it under storage pressure.
 * Safari decides by itself (home-screen apps are likely to get a yes); a no changes nothing.
 */

/** The part of navigator.storage this needs. */
export type StorageLike = {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
};

export type KeepResult = 'kept' | 'granted' | 'denied' | 'unsupported' | 'failed';

export async function keepStorage(storage: StorageLike | undefined): Promise<KeepResult> {
  if (!storage?.persist || !storage.persisted) return 'unsupported';
  try {
    if (await storage.persisted()) return 'kept';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    // Only a request: the app works the same either way, so a failure is not shown.
    return 'failed';
  }
}
