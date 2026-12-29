import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fragile, guardLoading, markFragile, resetFragile, watchPage } from './deviceGuard';

const mark = () => localStorage.getItem('oaa.viewer.loading');

describe('crash guard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetFragile();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    resetFragile();
  });

  it('turns fragile after a visit that died while loading, for a few days', () => {
    expect(fragile()).toBe(false);
    const done = guardLoading();
    expect(mark()).toBe('1');
    // The page dies here; the next visit finds the mark.
    resetFragile();
    expect(fragile()).toBe(true);
    expect(mark()).toBeNull();
    resetFragile();
    expect(fragile()).toBe(true);
    vi.advanceTimersByTime(4 * 24 * 3600 * 1000);
    resetFragile();
    expect(fragile()).toBe(false);
    done();
    vi.runAllTimers();
  });

  it('forgets the mark once loading is done and the page stayed alive', () => {
    const a = guardLoading();
    const b = guardLoading();
    a();
    a(); // twice is harmless
    vi.advanceTimersByTime(60_000);
    expect(mark()).toBe('1');
    b();
    expect(mark()).toBe('1');
    vi.advanceTimersByTime(10_000);
    expect(mark()).toBeNull();
    resetFragile();
    expect(fragile()).toBe(false);
  });

  it('does not take leaving the page for a crash', () => {
    const stop = watchPage();
    const done = guardLoading();
    window.dispatchEvent(new Event('pagehide'));
    expect(mark()).toBeNull();
    stop();
    done();
    vi.runAllTimers();
  });

  it('remembers a lost WebGL context', () => {
    markFragile();
    expect(fragile()).toBe(true);
  });
});
