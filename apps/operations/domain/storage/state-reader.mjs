// Coalesce refreshes and invalidate reads started before a local change.
// Abort alone is insufficient: a response may already have been decoded.
export function createStateReader({ read, apply, failed, settled }) {
  let current = null;
  return {
    refresh() {
      if (current) return current.promise;
      const request = {
        controller: new AbortController(),
        promise: null,
        timeout: null,
      };
      current = request;
      request.timeout = setTimeout(() => request.controller.abort(), 20000);
      request.promise = (async () => {
        const signal = request.controller.signal;
        let onAbort;
        const aborted = new Promise((_, reject) => {
          onAbort = () => reject(signal.reason || new Error('연결 시간 초과'));
          signal.addEventListener('abort', onAbort, { once: true });
        });
        try {
          // Some WebViews leave fetch pending during a Wi-Fi handover, even
          // after abort. Release the reader independently so it can reconnect.
          const value = await Promise.race([read(signal), aborted]);
          if (current === request && !signal.aborted) apply(value);
        } catch (error) {
          if (current === request) failed(error);
        } finally {
          clearTimeout(request.timeout);
          signal.removeEventListener('abort', onAbort);
          if (current === request) {
            current = null;
            settled();
          }
        }
      })();
      return request.promise;
    },
    cancel() {
      const request = current;
      current = null;
      clearTimeout(request?.timeout);
      request?.controller.abort();
    },
  };
}

export function nextClockDelay(columns, now, current = now) {
  // No second counter is shown. Wake on minute boundaries or a due assignment.
  let delay = 60000 - (now % 60000);
  for (const column of columns || []) {
    if (['draft', 'due'].includes(column.status) && column.at > now)
      delay = Math.min(delay, column.at - now);
  }
  // Catch up if rendering or a suspended tab crossed the next boundary.
  return Math.max(1, delay - (current - now));
}
