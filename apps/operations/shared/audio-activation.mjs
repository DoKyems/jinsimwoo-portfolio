// A swipe must never initialize audio on pointerdown/touchstart. Wait for a
// completed tap/click or a keyboard activation, which also carries permission
// to resume audio on mobile browsers.
export function bindAudioActivation(target, unlock) {
  const activate = (event) => {
    if (!event.isTrusted) return;
    if (
      event.type === 'keydown' &&
      (event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !['Enter', ' '].includes(event.key))
    )
      return;
    unlock();
  };
  const options = { capture: true, passive: true };
  target.addEventListener('click', activate, options);
  target.addEventListener('keydown', activate, options);
  return () => {
    target.removeEventListener('click', activate, options);
    target.removeEventListener('keydown', activate, options);
  };
}

export function createAudioActivation(createContext, isEnabled) {
  let context = null;
  let pending = null;
  function prepare() {
    if (!isEnabled()) return null;
    try {
      if (!context || context.state === 'closed') context = createContext();
      return context;
    } catch {
      return null;
    }
  }
  return {
    prepare,
    getContext: () => context,
    unlock() {
      if (!isEnabled() || context?.state === 'running' || pending) return;
      const ready = prepare();
      if (!ready) return;
      try {
        pending = Promise.resolve(ready.resume())
          .catch(() => {})
          .finally(() => {
            pending = null;
          });
      } catch {
        // Audio is optional; a denied/unsupported context must not affect input.
      }
    },
  };
}
