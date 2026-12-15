import '@testing-library/jest-dom/vitest'

// Browser features that jsdom doesn't have.
window.matchMedia ??= (query) => ({ matches: false, media: query }) as MediaQueryList
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Element.prototype.scrollTo ??= () => {}
