# Build it locally

[◀ back to install](install.md)

You need [Node.js](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
```

## Play while you hack

```sh
pnpm dev
```

Starts the Vite dev server with live reload. Open the address it prints.

## Build a static copy

```sh
pnpm build
pnpm preview
```

`pnpm build` type-checks and writes the finished game to `dist/`. `pnpm preview` serves that folder locally so you can try it. The contents of `dist/` are plain static files: copy them to any web host.

A static copy has no shared leaderboard. High scores stay in the player's own browser. To get a shared table, see [hosting with Docker](docker_hosting.md).

## Test

```sh
pnpm test
```
