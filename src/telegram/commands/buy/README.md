# Buy command module

This folder contains the `/buy` command split into focused modules:

- `index.ts` — command wiring and handlers. Exports `registerBuyCommand`.
- `state.ts` — per-user in-memory state shape and store.
- `parse.ts` — parsing `/buy` arguments (symbol and amount).
- `prompts.ts` — small helpers to ask the user for missing info.
- `keyboards.ts` — inline keyboards used by the flow.
- `clients.ts` — logger, Hyperion client, and lazy TokenList accessor.
- `format.ts` — formatting of the preview HTML message.
- `preview.ts` — heavy logic to build the buy preview using Redis + Hyperion.

Conventions:

- Use `import './x.js'` file extensions to align with `"type": "module"` and NodeNext.
- Keep long logic (Redis/Hyperion queries) out of the handler file.
- Reuse `state` for the multi-step flow. Consider persisting if you need durability.
- Keep text/UI pieces isolated so they can be reused by other commands (e.g., `/sell`).
