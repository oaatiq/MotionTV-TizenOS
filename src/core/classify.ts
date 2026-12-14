// Where a request failed, from what the TV saw and what the lab server saw. Status 0 alone cannot
// tell CORS from a dead network: the lab's record of the same request (by its rid) can.
//
//   ok                        the answer was read
//   http-NNN                  the answer was read, with an error status
//   opaque-answer             fetch(no-cors): an answer came, unreadable by design
//   timeout                   no answer within the time allowed
//   blocked-after-response    the server got the request and answered; the page was not let read it (CORS)
//   blocked-at-preflight      the server got only an OPTIONS preflight, never the request itself
//   not-reached               the server never saw the request (access policy, DNS, connection, TLS)
//   failed-reach-unknown      no answer, and no lab record to say whether the request left the TV
//   not-available             this way of fetching does not exist on this device

export interface ClientFacts {
  available: boolean;
  status: number;
  opaque: boolean;
  timedOut: boolean;
}

export interface ServerFacts {
  /** Whether the lab could be asked at all. */
  known: boolean;
  sawRequest: boolean;
  sawPreflight: boolean;
}

export function failureStage(client: ClientFacts, server: ServerFacts | null): string {
  if (!client.available) return 'not-available';
  if (client.opaque) return 'opaque-answer';
  if (client.status >= 200 && client.status <= 299) return 'ok';
  if (client.status > 0) return 'http-' + client.status;
  if (client.timedOut) return 'timeout';
  if (!server || !server.known) return 'failed-reach-unknown';
  if (server.sawRequest) return 'blocked-after-response';
  if (server.sawPreflight) return 'blocked-at-preflight';
  return 'not-reached';
}

/** Whether the server saw the request: "yes", "preflight-only", "no", or "unknown". */
export function reached(server: ServerFacts | null): string {
  if (!server || !server.known) return 'unknown';
  if (server.sawRequest) return 'yes';
  if (server.sawPreflight) return 'preflight-only';
  return 'no';
}

/** Whether a response's headers include any a CORS-bound page would not be shown (Server, X-…). */
export function showsNonSafelistedHeader(headers: string | null): boolean | null {
  if (headers === null) return null;
  var safelisted = ['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma'];
  var lines = headers.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var colon = lines[i].indexOf(':');
    if (colon <= 0) continue;
    if (safelisted.indexOf(lines[i].substring(0, colon).trim().toLowerCase()) < 0) return true;
  }
  return false;
}

/** The Access-Control-Allow-Origin value in [headers], when they show one. */
export function allowOrigin(headers: string | null): string | null {
  if (!headers) return null;
  var m = /(^|\n)\s*access-control-allow-origin\s*:\s*([^\r\n]*)/i.exec(headers);
  return m ? m[2].trim() : null;
}
