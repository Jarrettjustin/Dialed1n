/**
 * Convert a Netlify modern Web Request into the minimal Lambda event shape used
 * by the original (tested) backends; return their response as a Web Response.
 * No credentials are copied into this adapter or exposed to the browser.
 * Request body limits and auth checks remain inside each legacy handler.
 */
export function adaptLegacyHandler(handler) {
  if (typeof handler !== 'function') throw new TypeError('Legacy function handler is required');
  return async (request) => {
    try {
      const url = new URL(request.url);
      const event = {
        httpMethod: request.method,
        path: url.pathname,
        headers: Object.fromEntries(request.headers.entries()),
        queryStringParameters: Object.fromEntries(url.searchParams.entries()),
        body: request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text(),
        isBase64Encoded: false
      };
      const result = await handler(event);
      const status = result && Number.isInteger(result.statusCode) ? result.statusCode : 200;
      const headers = new Headers(result?.headers || {});
      if (!headers.has('content-type') && typeof result?.body === 'string') {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
      const mayHaveBody = status !== 204 && status !== 205 && status !== 304 && request.method !== 'HEAD';
      let body = mayHaveBody ? (result?.body ?? '') : null;
      if (result?.isBase64Encoded && body != null) body = Uint8Array.from(Buffer.from(body,'base64'));
      return new Response(body, {status, headers});
    } catch (error) {
      // Avoid returning stack traces, request payloads, credentials, or bearer tokens.
      console.error('[legacy-adapter] request failed:', error?.name || 'Error');
      return new Response(JSON.stringify({error: 'Request could not be completed.'}), {
        status: 500, headers: {'content-type': 'application/json; charset=utf-8'}
      });
    }
  };
}
