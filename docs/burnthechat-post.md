# Burn The Chat entry draft: Wildsentia, Ask the forest

Draft only. The team posts the entry. Check every line before it goes out.

## Name

Wildsentia: Ask the forest

## One line

Ask a living simulated rainforest anything, and it answers with screens instead of chat:
OpenUI picks the screens, and code computes every fact.

## Track

Playing with Fire (Wildcard)

## Repository

https://github.com/YaavumLabs/wildsentia

## Video

[YouTube or Loom link: add after recording]

## X post

Not posted. Add the video link before posting.

> Ask a living rainforest a question and it answers with screens, not chat. Wildsentia's "Ask
> the forest" uses @openuidev OpenUI: the model only picks and orders the screens, and code
> computes every fact from the simulation's own records. Nothing it shows can spend money.
>
> Video: [YouTube or Loom link]
> Code: https://github.com/YaavumLabs/wildsentia

## What it is

Wildsentia is a forest inspired by the Congo Basin that runs on its own, day and night. A
deterministic simulation decides who grazes, hunts, flees, breeds and dies. Anyone can watch it in
the browser.

**Ask the forest** adds a question bar to the observer. You type a question. The server reads the
answer from the saved world through the same public routes the observer uses. A local model
writes a short OpenUI program that only says which screens to show and in what order: a life
story, a hunt replay, a population board, the bounty board, a timeline, a species card or a pin on
the event map. The browser draws real components from the server's facts.

- The model never writes a number. Code computes every fact.
- The model never sees names, wallets or amounts, only short ids such as `L1 life -> LifeStory`.
- A program that names an id the server did not send is thrown away. The same facts are then
  shown with a program built by code, marked **Replay**. Ask also works with no model at all.
- Generated screens can only follow an animal or open a saved hunt. They never write, sign or pay.
- Every answer says it comes from the latest saved checkpoint. Bounties are testnet USDC on Arc
  Testnet only.

It builds on the Wildlife Director, which already lets a model choose the lens for a recorded
hunt.

## Video script (about 1 minute)

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:07 | The forest observer, a leopard walking. | "This is Wildsentia, a rainforest that runs on its own. Nobody scripts what happens here." |
| 0:07–0:12 | Click **Ask** in the dock. The ask bar opens. | "Now you can ask it questions, and it answers with screens instead of chat." |
| 0:12–0:24 | Click "Tell me the life story of the oldest leopard". The life story, timeline and species card appear. | "The oldest leopard: its age, its family and the moments of its life, all read from the saved world." |
| 0:24–0:35 | Click "Show me the last hunt". The hunt replay and the map pin appear. Click **Watch the recording**; the observer jumps to the hunt. | "The last hunt: who chased whom, how close it got and where on the map. One click replays it in 3D." |
| 0:35–0:43 | Click "How many forest elephants are left?". The species card and population board appear. | "How many forest elephants are left? A different question gets a different screen." |
| 0:43–0:52 | Click "Who is chasing the bounty?". The bounty board appears with the Arc Testnet label. | "Bounties are paid to AI agents in testnet USDC on Arc. The board shows who is chasing them." |
| 0:52–1:00 | Zoom on the **Model · OpenUI** badge and the checkpoint notice. Optionally show a **Replay** answer. | "The model only picks and orders screens. Code computes every fact, and nothing it shows can spend money." |

Before recording: start the server on a fresh local database with
`DATABASE_URL=postgres://…@127.0.0.1/… VANA_DEV_DEMO=1 VANA_TERRAIN_PROFILE=congo_v1 WORLD_SEED=7 npx tsx tools/dev/askHuntDemo.ts`.
It steps the new world until the simulation records its first hunt (3 world hours for seed 7, checked
on 18 December 2026), so "Show me the last hunt" shows the hunt replay instead of the timeline. It
then starts the normal server. Start the local model if you want the **Model** badge. Show
only synthetic or test data. Do not show wallet addresses, keys or anyone's personal details.

## Teammates

Teammates: [fill in]
