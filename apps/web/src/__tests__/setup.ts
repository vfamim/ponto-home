import '@testing-library/jest-dom/vitest';

// Node 25+ defines its own (undefined) localStorage, which hides the jsdom one.
if (!globalThis.localStorage) {
  const { jsdom } = globalThis as unknown as { jsdom: { window: Window } };
  Object.defineProperty(globalThis, 'localStorage', { value: jsdom.window.localStorage, configurable: true });
}
