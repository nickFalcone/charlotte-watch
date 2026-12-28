import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { alertSources, fetchAllAlertsWithStatus } from './registry';
import type { AlertSource, GenericAlert } from '../types/alerts';

function makeAlert(source: AlertSource): GenericAlert {
  return { id: `${source}-1`, source } as GenericAlert;
}

function getSource(id: AlertSource) {
  const source = alertSources.find(s => s.id === id);
  if (!source) throw new Error(`Unknown source: ${id}`);
  return source;
}

describe('fetchAllAlertsWithStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Replace every source, so that no test can reach the network
    for (const source of alertSources) {
      vi.spyOn(source, 'fetch').mockResolvedValue([makeAlert(source.id)]);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the other sources when one never responds', async () => {
    let stalledSignal: AbortSignal | undefined;
    vi.mocked(getSource('cmpd').fetch).mockImplementation(signal => {
      stalledSignal = signal;
      return new Promise(() => {});
    });

    const pending = fetchAllAlertsWithStatus();
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await pending;

    const responding = alertSources.map(s => s.id).filter(id => id !== 'cmpd');
    expect(result.alerts.map(a => a.source)).toEqual(responding);
    expect(responding.every(id => result.sources[id].success)).toBe(true);
    expect(result.sources.cmpd).toEqual({
      success: false,
      error: 'No response within 15 seconds',
    });
    expect(stalledSignal?.aborted).toBe(true);
  });

  it('reports a timed-out source as failed even if it turns the abort into an empty list', async () => {
    vi.mocked(getSource('cats').fetch).mockImplementation(
      signal => new Promise(resolve => signal?.addEventListener('abort', () => resolve([])))
    );

    const pending = fetchAllAlertsWithStatus();
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await pending;

    expect(result.sources.cats.success).toBe(false);
  });

  it('keeps a slow source that responds before the deadline', async () => {
    vi.mocked(getSource('duke').fetch).mockImplementation(
      () => new Promise(resolve => setTimeout(() => resolve([makeAlert('duke')]), 14_000))
    );

    const pending = fetchAllAlertsWithStatus();
    await vi.advanceTimersByTimeAsync(14_000);
    const result = await pending;

    expect(result.sources.duke).toEqual({ success: true });
    expect(result.alerts).toHaveLength(alertSources.length);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels every source when the caller aborts', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    for (const source of alertSources) {
      vi.mocked(source.fetch).mockImplementation(
        signal =>
          new Promise((_, reject) => {
            signals.push(signal);
            signal?.addEventListener('abort', () => reject(signal.reason));
          })
      );
    }

    const controller = new AbortController();
    const pending = fetchAllAlertsWithStatus(controller.signal);
    controller.abort();
    const result = await pending;

    expect(signals).toHaveLength(alertSources.length);
    expect(signals.every(signal => signal?.aborted)).toBe(true);
    expect(result.alerts).toEqual([]);
  });
});
