# Docker

Everything needed to build and run the game with its shared leaderboard. Run every command from the **repo root**, not from this directory.

| File | Purpose |
|---|---|
| `Dockerfile` | Builds the game, then a small Node image that serves it and the score API. |
| `Dockerfile.dockerignore` | Keeps `node_modules`, docs, tests and so on out of the build context. |
| `docker-compose.yml` | The real deployment: the app, a Cloudflare Tunnel, Sentry Relay and the outbound forwarder. |
| `docker-compose.local.yml` | Local testing override: the app only, on `http://localhost:8080`. |
| `relay/config.yml` | Sentry Relay config (proxy mode), built into the `relay` image by `relay/Dockerfile`. |
| `outbound-forwarder/nginx.conf` | nginx config for the app's requests to Google and Resend, built into the `outbound-forwarder` image by `outbound-forwarder/Dockerfile`. |
| `.env.example` | Template for `docker/.env`, which is gitignored. |

## Start locally

No tunnel and no `.env` needed. The server refuses to start without `GOOGLE_CLIENT_ID`, so export it in the shell first (the value is the public OAuth client id).

```sh
export GOOGLE_CLIENT_ID=<client id>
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
| `SENTRY_DSN` | Yes | none | Sentry DSN, or `off` to disable error reporting. The server refuses to start when it is empty. The local override sets `off`. |
| `SENTRY_ISSUES_URL` | Yes, unless `SENTRY_DSN` is `off` | none | `https` link to the Sentry issues page, used by `/admin`. |
| `GOOGLE_CLIENT_ID` | Yes | none | Google OAuth client id for the sign-in button. No client secret is used. The local override reads it from the host environment, so the Google button needs it exported there. |
| `RESEND_API_KEY` | Yes | none | Resend API key with sending access to the mail domain, or `off`. With `off`, confirmation links, password reset links and email change notices are printed to the container log instead of mailed. The local override sets `off`. |
| `RESEND_FROM` | Yes | none | Sender address on the Resend mail domain. May be empty when `RESEND_API_KEY` is `off`. |
| `SITE_URL` | Yes | none | Origin of the game, such as `https://dit-dahsteroids.dit-dah.net`. Reset links are built from it. The local override sets `http://localhost:8080`. |

The server also reads `PORT` (8080) and `DB_PATH` (`/data/scores.db`). The image sets both, so you shouldn't need to change them.

The server also requires `GOOGLE_SIGNING_KEYS_URL` and `RESEND_EMAILS_URL` (the second may be empty when `RESEND_API_KEY` is `off`). Compose sets both, so they do not go in `.env`: `docker-compose.yml` points them at the outbound forwarder, and the local override points them at Google and Resend directly.

## Sentry

Server and browser errors go to Sentry through the `relay` container (Sentry Relay in proxy mode, pinned to `getsentry/relay:26.4.0`). The app has no route to the internet. Only `relay`, `cloudflared` and `outbound-forwarder` are on `egress`; Relay's upstream is `https://sentry.io/`.

- `relay` runs in the real deployment and is parked behind a profile in the local override.
- Config: `relay/config.yml`. It is copied into the image by `relay/Dockerfile`, because Portainer git stacks cannot bind-mount files from the repo. It needs no credentials in proxy mode.

## Outbound forwarder

The app is only on the internal `backend` network, so it reaches Google and Resend through the `outbound-forwarder` container (nginx, pinned to `nginxinc/nginx-unprivileged:1.30.6-alpine`), which is on `backend` and `egress`. It forwards two requests and answers 404 to every other path:

| Path on the forwarder | Method | Upstream |
|---|---|---|
| `/google/oauth2/v3/certs` | GET | `https://www.googleapis.com/oauth2/v3/certs` (signing keys for Google sign-in) |
| `/resend/emails` | POST | `https://api.resend.com/emails` (password-reset mail) |

- TLS to the upstreams is verified against the image's CA bundle. Upstream hostnames are re-resolved through Docker's DNS.
- `Cache-Control` passes through unchanged; the app takes the key cache lifetime from its `max-age`.
- A new outbound call from the app needs a location in `outbound-forwarder/nginx.conf`.
- The forwarder runs in the real deployment and is parked behind a profile in the local override.

## Useful commands

```sh
docker compose -f docker/docker-compose.yml logs -f app     # follow the app log
docker compose -f docker/docker-compose.yml ps              # what is running
curl http://localhost:8080/healthz                          # local stack only
```

See [../docs/docker_hosting.md](../docs/docker_hosting.md) for the API and data details.
