import { redactString } from '../../common/logging/redaction';

/** Response bodies are only ever used for a short diagnostic snippet, never logged in full. */
const MAX_BODY_SNIPPET_LENGTH = 500;

/**
 * Builds the error message for a failed provider HTTP request (Pinata/Infura/web3.storage),
 * including a bounded, redacted snippet of the response body for diagnostics (#879).
 *
 * A provider's validation error response can echo back request details — a gateway describing
 * "why this request was rejected" sometimes quotes the offending header — so the body is run
 * through the same credential-scrubbing policy as the rest of the app's logs (`redactString`)
 * before it ever reaches an `Error` message a catch block might log, rather than trusting that
 * whatever eventually logs this message will redact it too.
 */
export function buildProviderErrorMessage(
  providerName: string,
  statusCode: number,
  rawBody: string,
): string {
  const snippet = redactString(rawBody.slice(0, MAX_BODY_SNIPPET_LENGTH)).trim();
  return snippet
    ? `${providerName} request failed with status ${statusCode}: ${snippet}`
    : `${providerName} request failed with status ${statusCode}`;
}
