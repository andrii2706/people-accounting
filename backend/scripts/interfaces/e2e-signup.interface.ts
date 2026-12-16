/** An answer of the API as the test sees it: JSON parsed, anything else as bytes. */
export interface ApiResponse<T = unknown> {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  /** JSON body, or null when the answer is not JSON. */
  json: T | null;
  bytes: Buffer;
}

/** The error body of the API (HttpExceptionFilter). */
export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  code?: string;
}

export type CaseResult = 'passed' | 'failed' | 'skipped';

/** One line of the summary. */
export interface CaseOutcome {
  name: string;
  result: CaseResult;
  ms: number;
  reason?: string;
}

/** What a passed happy path leaves for the later cases. */
export interface SignedUpCompany {
  edrpou: string;
  email: string;
  legalEntityId: string;
}

/** The checked settings the run works with. */
export interface E2eConfig {
  apiUrl: URL;
  /** COMPANY_REGISTRY_URL as the API uses it. */
  registryUrl: URL;
  /** The fake ЄДР for direct calls (it listens on 127.0.0.1 only). */
  fakeEdrUrl: URL;
  /** «127.a.b» — each simulated browser gets its own address in it (the throttler counts per address). */
  loopbackPrefix: string | null;
  runId: string;
}
