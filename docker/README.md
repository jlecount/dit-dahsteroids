# Docker

Everything needed to build and run the game with its shared leaderboard. Run every command from the **repo root**, not from this directory.

| File | Purpose |
|---|---|
| `Dockerfile` | Builds the game, then a small Node image that serves it and the score API. |
| `Dockerfile.dockerignore` | Keeps `node_modules`, docs, tests and so on out of the build context. |
| `docker-compose.yml` | The real deployment: the app plus a Cloudflare Tunnel. |
| `docker-compose.local.yml` | Local testing override: the app only, on `http://localhost:8080`. |
| `.env.example` | Template for `docker/.env`, which is gitignored. |

## Start locally

No tunnel, no account, no `.env` needed.

```sh
docker compose -f docker/docker-compose.yml -f docker/docker-compose.local.yml up --build
```

- Open `http://localhost:8080`. The port is bound to `127.0.0.1`, so only your machine can reach it.
- Scores are kept in their own volume, `dit-dahsteroids-local_scores`, separate from any real deployment.
- Stop it with `down`. Add `-v` only if you also want to delete the test scores.

```sh
docker compose -f docker/docker-compose.yml -f docker/docker-compose.local.yml down
```

## Start for real

This runs the app behind a Cloudflare Tunnel. The app publishes no port, so the tunnel is the only way in.

1. In the Cloudflare Zero Trust dashboard, create a tunnel. Add a public hostname with the service `http://app:8080`.
2. Copy `docker/.env.example` to `docker/.env` and set `TUNNEL_TOKEN` to the tunnel's token.
3. Start it:

```sh
docker compose -f docker/docker-compose.yml up -d --build
```

Scores are kept in the volume `dit-dahsteroids_scores`. The project name is pinned in `docker-compose.yml`, so it stays the same wherever the file lives.

## Environment variables

Set these in `docker/.env`. Compose reads that file automatically.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `TUNNEL_TOKEN` | Yes, for the real deployment | none | Cloudflare Tunnel token. Without it `cloudflared` exits. Not needed locally. |
| `TRUST_PROXY` | No | `1` | `1` means the server takes the client address from `CF-Connecting-IP` or `X-Forwarded-For` for its rate limit. Correct behind the tunnel. Use `0` if you publish the port yourself; the local override already does. |

The server also reads `PORT` (8080) and `DB_PATH` (`/data/scores.db`). The image sets both, so you shouldn't need to change them.

## Useful commands

```sh
docker compose -f docker/docker-compose.yml logs -f app     # follow the app log
docker compose -f docker/docker-compose.yml ps              # what is running
curl http://localhost:8080/healthz                          # local stack only
```

See [../docs/docker_hosting.md](../docs/docker_hosting.md) for the API and data details.
