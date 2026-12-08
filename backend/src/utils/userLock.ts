const pendingLocks = new Map<string, Promise<void>>();

/**
 * Serializes async operations per user key within the current Node process so
 * read-then-write checks (conflict detection, idempotency) avoid TOCTOU races.
 * Assumes a single-process deployment; multi-instance scaling needs a distributed lock or transaction.
 */
export async function withUserLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = pendingLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  pendingLocks.set(key, current);

  try {
    await previous;
    return await task();
  } finally {
    release();
    if (pendingLocks.get(key) === current) {
      pendingLocks.delete(key);
    }
  }
}
