<div align="center">
  <img src="https://raw.githubusercontent.com/wyzro/FreeFire-Apis/main/assets/banner.webp" width="100%" alt="freefire-apis" />
</div>

# FreeFire Apis

[![npm](https://img.shields.io/npm/v/%40wyzro%2Ffreefire-apis)](https://www.npmjs.com/package/@wyzro/freefire-apis)
[![license](https://img.shields.io/badge/license-GPL--3.0-blue)](./LICENSE)

A TypeScript library for Free Fire player data. Search for players, pull up profiles, stats and equipped items, or send profile likes. It handles guest login for you and ships with ready made tool definitions if you want to plug it into an LLM agent.

## Install

```bash
npm install @wyzro/freefire-apis
```

You need Node.js 18 or newer. Both ESM and CommonJS work, and the types are included.

## Usage

Log in with a guest account, then call whatever you need. The session is cached, so you only log in once.

```ts
import { FreeFireAPI } from '@wyzro/freefire-apis';

const api = new FreeFireAPI();
await api.login('guest-uid', 'guest-password');

const players = await api.searchAccount('FannBot');
const profile = await api.getPlayerProfile('7512027025');
const stats = await api.getPlayerStats('7512027025', 'br', 'career');
const items = await api.getPlayerItems('7512027025');
```

CommonJS works the same way:

```js
const { FreeFireAPI } = require('@wyzro/freefire-apis');
```

Sending likes has its own class:

```ts
import { LikeAPI } from '@wyzro/freefire-apis';

const like = new LikeAPI();
await like.sendLikes('target_uid', 'IND', 100);
```

## Game updates

Free Fire ships a new OB every few weeks. The library looks up the current client version and login host on its own, so most updates need nothing from you. If you ever need to pin a version, you can do it per call, per instance, or through an environment variable:

```ts
await api.searchAccount('FannBot', 'OB56');
const api56 = new FreeFireAPI(null, { obVersion: 'OB56' });
```

```bash
FF_OB_VERSION=OB56 node app.js
```

## Docs

- [API reference](./docs/api.md) covers every method, the like sender, and the LLM tools.
- [Guide](./docs/guide.md) covers configuration, credential pools, regions, and common errors.

## License

[GPL-3.0](./LICENSE)
