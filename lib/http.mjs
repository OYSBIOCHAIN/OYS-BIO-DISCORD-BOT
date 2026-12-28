// Reads an answer up to a limit, so that a broken server cannot fill the memory.
export async function readBody(res, maxBytes) {
  const tooLarge = () => Object.assign(new Error('the answer is too large'), { tooLarge: true });
  if (Number(res.headers.get('content-length')) > maxBytes) { res.body?.cancel().catch(() => {}); throw tooLarge(); }
  const parts = [];
  let size = 0;
  for await (const chunk of res.body || []) { // leaving the loop early cancels the stream
    size += chunk.length;
    if (size > maxBytes) throw tooLarge();
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString('utf8');
}
