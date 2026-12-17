import type { Plugin } from 'vite';
import { z } from 'zod/v4';
const rows = z
  .array(
    z.tuple([
      z.enum(['hunt', 'born', 'died', 'climb', 'parent_lost']),
      z.int().min(0).max(1000000),
      z.int().min(0).max(10000),
      z.int().min(0).max(100000),
      z.boolean(),
    ]),
  )
  .min(1)
  .max(40);
function choices(rows: (string | number | boolean)[][]) {
  return rows
    .map((r, i) => {
      const options = [
        ...(r[2] ? ['Chapters', 'Tracks', 'Lens'] : []),
        'Biography',
        'FieldNotes',
        ...(i === 0 ? ['Survey'] : []),
      ];
      return (
        'Row ' + i + ' ' + JSON.stringify(r) + ' allows ' + options.map((n) => n + '(' + i + ')').join(' ')
      );
    })
    .join('\n');
}
// llama.cpp can restrict token generation to evidence-backed OpenUI programs.
// The model still chooses the subject, lens and context. Client validation is mandatory.
export function grammar(rows: (string | number | boolean)[][]) {
  const call = (name: string, i: number) => JSON.stringify('root = ' + name + '(' + i + ')');
  const films = rows.flatMap((r, i) => (r[2] ? [i] : []));
  const subjects = films.length ? films : rows.map((_, i) => i);
  const lines = subjects.map((i) => {
    const head = films.length
      ? call('Chapters', i)
      : '(' + call('Biography', i) + ' | ' + call('FieldNotes', i) + ')';
    const context = '(' + call('Biography', i) + ' | ' + call('FieldNotes', i) + ')';
    const shots = films.length
      ? ' nl (' + call('Lens', i) + ' | ' + call('Tracks', i) + ') (nl ' + context + ')?'
      : '';
    return head + shots + ' nl ' + call('Survey', 0);
  });
  return 'root ::= ' + lines.join(' | ') + '\nnl ::= "\\n"';
}
const instruction =
  'Choose an interactive wildlife programme. Evidence rows are [kind, actor count, recorded phase count, peak distance in metres, chase present]. Prefer a recorded hunt with changing separation for Chapters(index). Choose Lens(index) for a close chase or Tracks(index) for movement. These three require phase count > 0 and must reference the same hunt. For a recording include Chapters first. Choose Biography(index) for a birth or death, FieldNotes(index) for species observations. Finish with Survey(0) for the forest index. Output 2 to 5 unique independent OpenUI Lang programs, exactly one per line. Replace index with the integer from the evidence row. Every line MUST start with root = followed by one allowed call copied exactly. No markdown. Example output for a hypothetical input:\nroot = Chapters(2)\nroot = Lens(2)\nroot = Survey(0)';

import { createServer, type RequestListener } from 'node:http';
import { pathToFileURL } from 'node:url';

// Standalone mode sits behind a same-origin reverse proxy. Trust no forwarded headers.
// Only the validated enum, number and boolean tuples become model input.
export function handler(origin?: string): RequestListener {
  let busy = false;
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const fail = (status: number) => {
      if (!res.headersSent) res.statusCode = status;
      res.end();
    };
    const host = req.headers.host;
    if (!host || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? ''))
      return fail(403);
    if (origin ? host !== new URL(origin).host : !/^(127\.0\.0\.1|localhost):\d+$/.test(host))
      return fail(403);
    const expected = origin ?? 'http://' + host;
    const { BURN_MODEL: model, BURN_ENDPOINT: url, BURN_KEY: key } = process.env;
    if (!model || !url || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(url)) return fail(503);
    if (req.method === 'GET') return fail(204);
    if (
      req.method !== 'POST' ||
      req.headers.origin !== expected ||
      req.headers['content-type'] !== 'application/json'
    )
      return fail(403);
    if (Number(req.headers['content-length']) > 4096) return fail(413);
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    let acquired = false;
    try {
      let raw = '';
      for await (const part of req) {
        raw += part;
        if (raw.length > 4096) return fail(413);
      }
      let input;
      try {
        input = rows.safeParse(JSON.parse(raw));
      } catch {
        return fail(400);
      }
      if (!input.success) return fail(400);
      if (busy) return fail(429);
      busy = acquired = true;
      const answer = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(150000)]),
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: 'Bearer ' + key } : {}),
        },
        body: JSON.stringify({
          model,
          ...(process.env.BURN_LLAMA_GRAMMAR === '1' ? { grammar: grammar(input.data) } : {}),
          stream: true,
          temperature: 0,
          max_tokens: 160,
          messages: [
            { role: 'system', content: instruction },
            { role: 'user', content: choices(input.data) },
          ],
        }),
      });
      if (!answer.ok || !answer.body) return fail(502);
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      let pending = '',
        line = '',
        count = 0;
      for await (const part of answer.body.pipeThrough(new TextDecoderStream())) {
        pending += part;
        if (pending.length > 32768) throw Error();
        const lines = pending.split('\n');
        pending = lines.pop()!;
        for (const item of lines) {
          if (!item.startsWith('data:')) continue;
          const value = item.slice(5).trim();
          if (value === '[DONE]') {
            if (line.trim()) emit(line);
            res.end('END\n');
            return;
          }
          const delta = JSON.parse(value).choices?.[0]?.delta?.content ?? '';
          if (typeof delta !== 'string' || delta.length > 1024) throw Error();
          line += delta;
          const complete = line.split('\n');
          line = complete.pop()!;
          if (line.length > 120) throw Error();
          for (const text of complete) if (text.trim()) emit(text);
        }
      }
      function emit(text: string) {
        if (
          ++count > 5 ||
          !/^root\s*=\s*(Chapters|Lens|Tracks|Biography|FieldNotes|Survey)\(\d{1,2}\)$/.test(text.trim())
        )
          throw Error();
        res.write(text.trim() + '\n');
      }
      fail(502);
    } catch {
      fail(502);
    } finally {
      abort.abort();
      if (acquired) busy = false;
    }
  };
}
export function directorModel(): Plugin {
  return {
    name: 'local-director',
    configureServer(server) {
      server.middlewares.use('/__director', handler());
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = process.env.BURN_ORIGIN;
  if (
    !origin ||
    new URL(origin).origin !== origin ||
    !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
  )
    throw Error('Set the exact HTTPS site origin or local HTTP preview origin');
  const serve = handler(origin);
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, (req, res) => {
    if (req.url !== '/__director') {
      res.writeHead(404).end();
      return;
    }
    serve(req, res);
  });
  server.listen(Number(process.env.BURN_PORT ?? 5917), '127.0.0.1');
}
