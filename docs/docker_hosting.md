# Host it with Docker

[◀ back to install](install.md)

The game is a static site, so it runs anywhere. The Docker image adds an optional shared leaderboard: a small Node server serves the game and keeps scores in SQLite.

## Run it

```sh
docker compose up -d --build
```

The container listens on port 8080 and publishes nothing by default. Either put a reverse proxy or tunnel on the same Docker network and point it at `http://app:8080`, or add a `docker-compose.override.yml` for local testing:

```yaml
services:
  app:
    ports:
      - "8080:8080"
```

## Data

Scores are stored in `/data/scores.db`, on the named volume `scores`. Back it up by copying that volume. Deleting the volume resets the leaderboard.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TRUST_PROXY` | `0` | Set to `1` when traffic arrives only through a proxy or tunnel. The server then uses `CF-Connecting-IP` or `X-Forwarded-For` for its per-client rate limit. Leave it off if the port is exposed directly, or clients could spoof their address. |
| `PORT` | `8080` | Listen port inside the container. |
| `DB_PATH` | `/data/scores.db` | SQLite file. |

## API

- `GET /api/scores`: the top 10, best first.
- `POST /api/scores`: body `{ "score": 123, "wpm": 18, "name": "K1ABC" }`; `name` is optional. Limited to 10 per minute per client.
- `GET /healthz`: liveness.

Scores come from the browser and cannot be treated as tamper-proof.

## Without Docker

You can also run the server directly. It needs Node.js 22.13 or newer.

```sh
pnpm install
pnpm build
node server/index.mjs
```

It reads the same settings as the container, and `DB_PATH` defaults to `./data/scores.db` here.
