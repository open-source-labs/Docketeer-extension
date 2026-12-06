export interface Section<S> {
  get(): S;
  set(next: S): void;
}

// Only the current read may publish. A mutation can invalidate it by clearing its request ID.
export function inventoryRead<S, T>(section: Section<S>, key: keyof S,
  load: (signal: AbortSignal) => Promise<T>,
  begin: (state: S, id: string) => S,
  success: (state: S, rows: T) => S,
  failure: (state: S, aborted: boolean) => S) {
  return async (signal = new AbortController().signal) => {
    const id = crypto.randomUUID();
    section.set(begin(section.get(), id));
    const cancel = () => {
      if (section.get()[key] === id) section.set(failure(section.get(), true));
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      signal.throwIfAborted();
      const rows = await load(signal);
      if (section.get()[key] === id) section.set(success(section.get(), rows));
    } catch (error) {
      if (section.get()[key] === id) section.set(failure(section.get(), signal.aborted));
      throw error;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  };
}
