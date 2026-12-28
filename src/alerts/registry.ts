import type { AlertSource, GenericAlert } from '../types/alerts';
import {
  nwsSource,
  faaSource,
  dukeSource,
  ncdotSource,
  catsSource,
  cmpdSource,
  cmsSource,
  cfdSource,
  hereFlowSource,
} from './sources';

export interface AlertSourceDefinition {
  id: AlertSource;
  label: string;
  fetch: (signal?: AbortSignal) => Promise<GenericAlert[]>;
  staleTime?: number;
}

export interface AlertSourceStatus {
  success: boolean;
  error?: string;
}

export type AlertSourcesStatus = Record<AlertSource, AlertSourceStatus>;

export interface AlertsResult {
  alerts: GenericAlert[];
  sources: AlertSourcesStatus;
  fetchedAt: Date;
}

// Registry of all alert sources
export const alertSources: AlertSourceDefinition[] = [
  nwsSource,
  faaSource,
  dukeSource,
  ncdotSource,
  catsSource,
  cmpdSource,
  cmsSource,
  cfdSource,
  hereFlowSource,
];

// How long one source may take before it is reported as failed. Some sources chain two
// upstream requests behind a single call, so this is longer than one request should need.
const SOURCE_TIMEOUT_MS = 15_000;

// Fetch one source, rejecting at the deadline so a stalled upstream cannot hold up the others.
// Racing, rather than only aborting, matters: some sources catch the abort and return [],
// which would report a timed-out source as connected with no alerts.
async function fetchSourceWithDeadline(
  source: AlertSourceDefinition,
  signal?: AbortSignal
): Promise<GenericAlert[]> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const timeoutError = new Error(`No response within ${SOURCE_TIMEOUT_MS / 1000} seconds`);
      reject(timeoutError);
      controller.abort(timeoutError);
    }, SOURCE_TIMEOUT_MS);
  });

  try {
    return await Promise.race([source.fetch(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

// Fetch all alerts from registered sources in parallel
export async function fetchAllAlertsWithStatus(signal?: AbortSignal): Promise<AlertsResult> {
  const alerts: GenericAlert[] = [];
  const sources: Partial<AlertSourcesStatus> = {};

  // Initialize all sources as not successful
  for (const source of alertSources) {
    sources[source.id] = { success: false };
  }

  // Fetch all sources in parallel using Promise.allSettled
  const results = await Promise.allSettled(
    alertSources.map(async source => ({
      sourceId: source.id,
      alerts: await fetchSourceWithDeadline(source, signal),
    }))
  );

  // Process results
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const sourceId = alertSources[i].id;

    if (result.status === 'fulfilled') {
      alerts.push(...result.value.alerts);
      sources[sourceId] = { success: true };
    } else {
      sources[sourceId] = {
        success: false,
        error: result.reason instanceof Error ? result.reason.message : 'Unknown error',
      };
    }
  }

  return {
    alerts,
    sources: sources as AlertSourcesStatus,
    fetchedAt: new Date(),
  };
}
