# Host it with Docker

[◀ back to install](install.md)

The game is a static site, so it runs anywhere. The Docker image adds an optional shared leaderboard: a small Node server serves the game and keeps scores in SQLite.

## Run it

```sh
docker compose -f docker/docker-compose.yml up -d --build
```

The `app` container listens on port 8080 and publishes nothing. A `cloudflared` container in the same Compose file is the only way in.

### Tunnel setup

1. In the Cloudflare Zero Trust dashboard, create a tunnel and add a public hostname with the service `http://app:8080`.
2. Copy `docker/.env.example` to `docker/.env` and paste the tunnel token into `TUNNEL_TOKEN`. `.env` is gitignored.
3. Run the command above.

Without a tunnel, test locally with the bundled override. It publishes `http://localhost:8080`, keeps its scores in a separate volume, and does not start the tunnel:

```sh
docker compose -f docker/docker-compose.yml -f docker/docker-compose.local.yml up --build
docker compose -f docker/docker-compose.yml -f docker/docker-compose.local.yml down -v   # also wipes the test scores
```

## Data

Scores are stored in `/data/scores.db`, on the named volume `scores`. Back it up by copying that volume. Deleting the volume resets the leaderboard.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TRUST_PROXY` | `1` in Compose, `0` in the server | With `1` the server uses `CF-Connecting-IP` or `X-Forwarded-For` for its per-client rate limit. Compose defaults to `1` because it publishes no port. Set `0` if you expose the port directly, or clients could spoof their address; `docker/docker-compose.local.yml` does. |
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
