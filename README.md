<div align="center">
  <img src="https://raw.githubusercontent.com/wyzro/FreeFire-Apis/main/assets/banner.webp" width="100%" alt="freefire-apis" />
</div>

# FreeFire Apis `v3.1.0`

[![npm](https://img.shields.io/npm/v/%40wyzro%2Ffreefire-apis)](https://www.npmjs.com/package/@wyzro/freefire-apis)
[![license](https://img.shields.io/badge/license-GPL--3.0-blue)](./LICENSE)

Integrate Free Fire player data into your apps, bots, or AI agents. Search players, fetch profiles/stats/items, and send likes — with guest authentication, live OB/client version discovery, and built-in AI tool calling for LLMs.

- **OB56-ready** — MajorLogin secure token, rotated AES, and live version/host discovery with `settings.yaml` fallback
- **ESM + CommonJS** — `import` and `require` both work, types included (`@wyzro/freefire-apis/types` subpath too)
- **AI tool calling** — OpenAI-compatible function schemas + executor for Groq/OpenAI/Claude-style agents
- **Bring your own guest account** — the package does not bundle credentials; log in with `api.login(uid, password)` (repo clones can use a local `config/credentials/` pool)

```bash
npm install @wyzro/freefire-apis
```

```ts
import { FreeFireAPI } from '@wyzro/freefire-apis';
const api = new FreeFireAPI();
await api.login('guest-uid', 'guest-password'); // your own guest credential
const players = await api.searchAccount('nickname');
```

## OB Version Override

If the game has moved to a newer OB than the library default, pass it directly — no library update needed:

```ts
await api.searchAccount('FannBot', 'OB56');

const api56 = new FreeFireAPI(null, { obVersion: 'OB56' });

// Without code changes:
 // FF_OB_VERSION=OB56 node app.js
```

Priority: **request > instance > env > `config/settings.yaml`**. Details: [`./docs/configuration.md`](./docs/configuration.md).

## Docs

| Doc | What |
|-----|------|
| [`./docs/quickstart.md`](./docs/quickstart.md) | Install, first API call, auth flow |
| [`./docs/api-reference.md`](./docs/api-reference.md) | All methods: search, profile, stats, items, register, like |
| [`./docs/ai-tool-calling.md`](./docs/ai-tool-calling.md) | LLM integration (Groq, OpenAI, Claude) |
| [`./docs/configuration.md`](./docs/configuration.md) | OB override, `settings.yaml`, credentials, regions |
| [`./docs/troubleshooting.md`](./docs/troubleshooting.md) | Common errors, OB updates, debug tips |
| [`./docs/full_testing.md`](./docs/full_testing.md) | Full test logs with raw output |
| [`./docs/publishing.md`](./docs/publishing.md) | Releases via GitHub Packages (no npm account) |
| [`./llms.txt`](./llms.txt) | Full context dump for LLM vibecoding |
| [`./CONTRIBUTING.md`](./CONTRIBUTING.md) | Conventional Commits requirement |

Test status: [`./docs/full_testing.md`](./docs/full_testing.md) (last verified 20 December 2026, OB56).

## License

[GPL-3.0](./LICENSE)
