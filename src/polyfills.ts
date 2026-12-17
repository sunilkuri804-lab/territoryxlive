import { Buffer } from 'buffer';

const g = globalThis as typeof globalThis & {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
};

if (!g.global) {
  g.global = g;
}
if (!g.Buffer) {
  g.Buffer = Buffer;
}
if (typeof window !== 'undefined') {
  const w = window as Window & { Buffer?: typeof Buffer };
  if (!w.Buffer) {
    w.Buffer = Buffer;
  }

  // Ensure strict-mode libraries creating objects inheriting from window
  // (e.g. F.prototype = window; this.fetch = false) do not throw when
  // window.fetch is exposed as a getter-only accessor by an iframe sandbox.
  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (desc && desc.get && !desc.set && desc.configurable) {
      const getter = desc.get;
      Object.defineProperty(window, 'fetch', {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        get: getter,
        set(val: unknown) {
          if (this && this !== window) {
            Object.defineProperty(this, 'fetch', {
              value: val,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          }
        },
      });
    }
  } catch {
    // ignore non-configurable fetch environments
  }
}

