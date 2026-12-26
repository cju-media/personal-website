// Cloudflare's static file serving ignores Range requests and always sends the
// whole file. Safari refuses to play audio that way, and no browser can skip
// ahead. This answers them for /assets/scores/ (see run_worker_first in
// wrangler.jsonc). Every other path is still served as a plain static file.
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if (request.method !== "GET" || response.status !== 200) return response;

    const headers = new Headers(response.headers);
    headers.set("Accept-Ranges", "bytes");

    const range = parseRange(request.headers.get("Range"));
    const ifRange = request.headers.get("If-Range");
    if (!range || (ifRange && ifRange !== headers.get("ETag"))) {
      return new Response(response.body, { status: 200, headers });
    }

    const file = await response.arrayBuffer();
    const size = file.byteLength;
    const start = range.suffix !== undefined ? Math.max(size - range.suffix, 0) : range.start;
    const end = Math.min(range.end ?? size - 1, size - 1);
    if (start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(file.slice(start, end + 1), { status: 206, headers });
  },
};

// Reads "bytes=0-99", "bytes=100-" and "bytes=-100". Anything else, including
// several ranges at once, gets the whole file, which the standard allows.
function parseRange(header) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) return { suffix: Number(match[2]) };
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : undefined;
  return end !== undefined && end < start ? null : { start, end };
}
