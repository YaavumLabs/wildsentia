import { createServer, type RequestListener } from 'node:http';
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { directorModel } from '../directorModel.js';
import { test, vi } from 'vitest';

test('the local director gateway checks origin and evidence, streams complete roots and propagates cancellation', async () => {
  const rows = [['hunt', 2, 3, 5, true]];
  const line = 'root = Chapters(0)';
  let mode = 'good';
  const closed = Promise.withResolvers<void>();
  const mock = createServer(async (req, res) => {
    for await (const _ of req) {
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    function token(content: string) {
      return 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n';
    }
    if (mode === 'cancel') {
      res.on('close', () => closed.resolve());
      res.write(token(line + '\n'));
      return;
    }
    if (mode === 'bad') {
      res.end(token('root = X(@Send())\n') + 'data: [DONE]\n\n');
      return;
    }
    const x = token(line + '\n');
    res.write(x.slice(0, 15));
    setTimeout(() => res.end(x.slice(15) + token('root = Survey(0)') + 'data: [DONE]\n\n'), 15);
  }).listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const endpoint = 'http://127.0.0.1:' + (mock.address() as { port: number }).port + '/test';
  vi.stubEnv('BURN_ENDPOINT', endpoint);
  vi.stubEnv('BURN_MODEL', 'test');
  vi.stubEnv('BURN_KEY', undefined);
  let middleware: RequestListener | undefined;
  const plugin = directorModel();
  const configure = plugin.configureServer as (s: {
    middlewares: { use: (path: string, handler: RequestListener) => void };
  }) => void;
  configure({ middlewares: { use: (_, handler) => (middleware = handler) } });
  assert.ok(middleware);
  const svc = createServer(middleware).listen(0, '127.0.0.1');
  await once(svc, 'listening');
  const origin = 'http://127.0.0.1:' + (svc.address() as { port: number }).port;
  const call = (o = origin, body = rows, signal?: AbortSignal) =>
    fetch(origin, {
      method: 'POST',
      headers: { origin: o, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  try {
    assert.equal((await call('http://example.com')).status, 403);
    assert.equal((await call(origin, [['chat', 'private']])).status, 400);
    assert.equal(await (await call()).text(), line + '\nroot = Survey(0)\nEND\n');
    mode = 'bad';
    assert.equal(await (await call()).text(), '');
    mode = 'cancel';
    const stop = new AbortController();
    const r = await call(origin, rows, stop.signal);
    assert.equal(r.status, 200);
    assert.equal((await call()).status, 429);
    stop.abort();
    await Promise.race([
      closed.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('stream still open')), 3000).unref()),
    ]);
  } finally {
    svc.closeAllConnections();
    mock.closeAllConnections();
    svc.close();
    mock.close();
    vi.unstubAllEnvs();
  }
});
