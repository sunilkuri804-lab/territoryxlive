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
}
