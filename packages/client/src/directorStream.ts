import { useEffect, useState } from 'react';
// An independently valid OpenUI root per line. Never parse partial tokens or execute model actions.
export function program(line: string) {
  const match = /^root\s*=\s*([A-Z][a-zA-Z]+)\((0|[1-9]\d?)\)$/.exec(line);
  if (!match) throw Error();
  return { name: match[1]!, index: Number(match[2]), line };
}
export type Part = ReturnType<typeof program>;
export function useProgram(
  local: string[],
  data: unknown[],
  allowed: (part: Part, prior: Part[]) => boolean,
  revision: number,
) {
  const [configured, setConfigured] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    void fetch('/__director', {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(5000)]),
    })
      .then((r) => {
        if (!stop.signal.aborted) setConfigured(r.status === 204);
      })
      .catch(() => {});
    return () => stop.abort();
  }, []);
  const [view, set] = useState({
    parts: local.map(program),
    status: 'Local OpenUI',
  });
  useEffect(() => {
    if (!revision || !data.length) return;
    const stop = new AbortController();
    const parts: Part[] = [];
    set({ parts: [], status: 'Composing…' });
    async function run() {
      const response = await fetch('/__director', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(155000)]),
      });
      if (!response.ok || !response.body) throw Error();
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done || stop.signal.aborted) throw Error();
        pending += value;
        if (pending.length > 2048) throw Error();
        const lines = pending.split('\n');
        pending = lines.pop()!;
        for (const line of lines) {
          if (line === 'END' && parts.length >= 2) {
            if (lines.at(-1) !== 'END' || pending || !(await reader.read()).done || stop.signal.aborted)
              throw Error();
            set({ parts, status: 'Model · OpenUI' });
            return;
          }
          const part = program(line);
          if (parts.length >= 5 || parts.some((p) => p.name === part.name) || !allowed(part, parts))
            throw Error();
          parts.push(part);
          set({ parts: [...parts], status: 'Streaming OpenUI…' });
        }
      }
    }
    void run().catch(() => {
      if (!stop.signal.aborted)
        set({ parts: local.map(program), status: 'Model unavailable or invalid · Local OpenUI' });
      stop.abort();
    });
    return () => stop.abort();
    // Evidence is immutable for this mounted report.
  }, [revision]);
  return { ...view, configured };
}
