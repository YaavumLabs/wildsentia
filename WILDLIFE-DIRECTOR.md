# Wildlife Director

Open **Director** on the normal forest observer. Leave the simulation running. Choose **Watch recording** for a saved encounter or **Direct with local AI** to let the model choose a subject and interface. Auto highlight chooses a retained recording by chapter count. Auto changes lenses during playback. Neither feature starts on page load.

The observer uses its existing /live scene clock, the bounded notable event feed and the event map. Four candidate encounters are checked for matching actors and a completed timeline. The journal samples up to forty events and preserves different event kinds. Totals describe this selection only. Each biography uses the public passport at its own observation time. A missing recording leaves a journal entry. Missing lineage stays unknown.

Follow either animal or frame both, seek to a chapter, predict or skip, reveal the stored outcome and replay the finish. Long approaches can play faster. Positions between samples are interpolated. Terrain and models come from the observer. No prediction is sent to the server. Close returns to the observer.

## Running and verification

Use the standard forest server with an isolated database for development. Build with `npm ci`, `npm run build` and `npm run build -w @vana/client`. Serve packages/client/dist with the existing /api/ prefix stripped on the forest HTTP upstream and /live upgraded to the same world's WebSocket server. Keep the normal routing for other observer pages. If the world is down the director will report it. There is no bundled example world.

Run `npm run typecheck` and `npm test -- packages/client/test`. In a browser verify that actor switches retain time, no result appears before the pause, replay does not change the live follow target and a reconnect can refresh the journal. Unit fixtures live under test only.

The model sees event kind, actor count, phase count, maximum separation rounded to metres and a chase flag. It selects Chapters, Tracks, Lens, Biography, FieldNotes or Survey by index. The client owns all camera and playback actions.

## Model service

Use a server-local OpenAI-compatible streaming chat endpoint on loopback. The gateway is optional. Install dependencies including tsx, run the command below from the repository root with Node 22 and supply these variables to the gateway process only.

| Setting | Value |
| --- | --- |
| BURN_ORIGIN | Exact site origin, including scheme and no trailing slash. HTTPS in production. |
| BURN_ENDPOINT | Loopback HTTP URL with port and path such as `http://127.0.0.1:5930/v1/chat/completions` |
| BURN_MODEL | Provider's local model alias |
| BURN_KEY | Optional private bearer credential from the server secret store |
| BURN_LLAMA_GRAMMAR | Set to 1 with llama.cpp for per-request constrained decoding. Leave unset for other servers. |
| BURN_PORT | Default 5917 |

```sh
node --import tsx packages/client/directorModel.ts
```

Proxy only `/__director` from the same hostname to `127.0.0.1:5917`. Preserve the public Host and browser Origin, strip cookies and Authorization, disable caching and response buffering, limit bodies to 4096 bytes, throttle requests at the edge and allow 160 seconds for streaming. Keep the provider private and authenticated. Do not log request bodies, responses or credentials. The gateway admits one inference at a time, rejects redirects and aborts on disconnect. Never place BURN variables in a browser bundle. The Vite development middleware handles this path directly for a loopback dev origin.

GET 204 indicates configuration only. The AI button starts inference. The browser renders complete validated OpenUI Lang roots as they arrive through @openuidev/react-lang. It marks a response as model output only after the end marker and a clean close. A timeout, unsupported action or invalid reference restores deterministic OpenUI from the same records. With the gateway disabled the rest of the observer remains usable. Test the disconnected and unconfigured cases before rollout. Roll back the client bundle and remove the single proxy rule to disable the integration.
