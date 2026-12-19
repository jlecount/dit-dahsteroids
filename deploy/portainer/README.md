# Portainer redeploy

`redeploy.sh` manually redeploys a git-backed Portainer stack through the Portainer API. Portainer pulls the latest commit of the stack's branch and re-runs compose, which rebuilds the `app` image from source. It does not run automatically, so run it after you push.

## Prerequisites

- `bash`, `curl`, and `jq` installed locally.
- A Portainer stack created from this Git repository ("Repository" build method). The script refuses stacks that aren't git-backed, because `app` uses `build: context: ..` and the image exists only locally.
- A Portainer API access token: **My account → Access tokens → Add access token**.

## One-time account setup

Status: done 2026-12-19. Kept as a record of what the stack's account settings depend on.

This setup is manual because it lives in third-party consoles (Google Cloud and Resend) and in Cloudflare's DNS, none of which this repo can reach through an API. Re-do a step only when its credential or domain changes.

1. **Google OAuth client** (Google Cloud Console → APIs & Services → Credentials → OAuth client ID, type Web application):
   - Authorized JavaScript origins, with no trailing slash and the port included when there is one. Google matches them exactly. Register `https://dit-dahsteroids.dit-dah.net`, `http://localhost`, `http://localhost:8080` (the Docker local override) and `http://localhost:5057` (the local browser check). Google's guidance for local testing is to add both `http://localhost` and `http://localhost:<port_number>`; without the plain `http://localhost` origin the Google button fails with "The given origin is not allowed for the given client ID". `http://localhost:5173` (the Vite dev server) is also registered in the console but is not needed: that server has no `/api`, so account pages do not work on it.
   - Authorized redirect URIs: none. The game uses Google Identity Services to return an ID token to the page, so no redirect URI is registered.
   - Copy the client id into the stack's `GOOGLE_CLIENT_ID`. No client secret is needed; the server does not exchange codes.
2. **Resend sending domain** `mail.dit-dah.net`:
   - Add the domain in Resend and create the DNS records it lists (SPF, DKIM) in the Cloudflare DNS zone for `dit-dah.net`. Wait until Resend shows the domain as verified.
   - Add a DMARC record on `dit-dah.net` in Cloudflare so receivers have a policy for mail from the domain.
   - Set the stack's `RESEND_FROM` to a sender address on `mail.dit-dah.net`.
3. **Resend API key**: create a key with sending access only, restricted to the `mail.dit-dah.net` domain. Copy it into the stack's `RESEND_API_KEY`. A full-access key is not needed; the server only sends mail.
4. **`SITE_URL`**: set the stack's `SITE_URL` to `https://dit-dahsteroids.dit-dah.net`. Password reset links are built from it.

## Configuration

The script reads everything from environment variables. Nothing is stored in the repo.

| Variable | Required | Description |
|---|---|---|
| `PORTAINER_URL` | yes | Base URL, e.g. `https://portainer.lan:9443` |
| `PORTAINER_API_KEY` | yes | Access token from Portainer |
| `PORTAINER_STACK_NAME` | yes | Name of the stack in Portainer |
| `PORTAINER_INSECURE` | no | `1` skips TLS verification (self-signed cert) |
| `PORTAINER_PULL_IMAGE` | no | `1` also pulls newer base images (e.g. `cloudflared:latest`). Default `0`, since `app` is built locally and there is nothing to pull |
| `PORTAINER_GIT_USER` / `PORTAINER_GIT_TOKEN` | no | Only if the stack's git repo is private |
| `SITE_URL` | yes | Base URL of the game, e.g. `https://game.example.com`. Used for the maintenance page |
| `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` | yes | Cloudflare Access service token that may reach `/admin*` |
| `SKIP_MAINTENANCE` | no | `1` skips the idle wait, the maintenance page, and its dismissal. Required on the first run, against a server that predates the maintenance page |

The stack must have `SENTRY_DSN`, `SENTRY_ISSUES_URL`, `GOOGLE_CLIENT_ID`, `RESEND_API_KEY`, `RESEND_FROM` and `SITE_URL` in its Portainer environment. The script exits before any change if one is missing. The values come from the account setup above.

A convenient setup is a git-ignored `.envrc` in the repo root, loaded by [direnv](https://direnv.net/):

```sh
export PORTAINER_URL=https://portainer.lan:9443
export PORTAINER_API_KEY=ptr_xxxxxxxx
export PORTAINER_STACK_NAME=dit-dahsteroids
export PORTAINER_INSECURE=1
export SITE_URL=https://game.example.com
export CF_ACCESS_CLIENT_ID=xxxxxxxx.access
export CF_ACCESS_CLIENT_SECRET=xxxxxxxx
```

Then run `direnv allow` once. In fish, direnv needs `direnv hook fish | source` in your fish config. `.envrc` is listed in `.gitignore`. Never commit it.

## Usage

1. Commit and push your changes to the branch the stack tracks.
2. Run:

   ```sh
   ./deploy/portainer/redeploy.sh
   ```

Output on success:

```
Redeploying 'dit-dahsteroids' (id=3) from refs/heads/main
Done.
```

## What it does

1. Looks up the stack by name (`GET /api/stacks`).
2. Aborts if the stack has no git config, or if its environment lacks `SENTRY_DSN` or `SENTRY_ISSUES_URL`.
3. Unless `SKIP_MAINTENANCE=1`: `POST /admin/maintenance_page?only_if_idle=true` every 10 s until the site has no active game, for up to 30 min. The maintenance page then serves 503 to players.
4. Calls `PUT /api/stacks/{id}/git/redeploy` with the stack's existing environment variables, the same branch, and `prune: true` (removes services no longer in the compose file).
5. Polls `GET /healthz` every 5 s until it returns 200, for up to 5 min.
6. Unless `SKIP_MAINTENANCE=1`: `POST /admin/maintenance_page?dismiss=true`.

Output while waiting for players to finish:

```
waiting: 2 game(s) active
waiting: 1 game(s) active
Redeploying 'dit-dahsteroids' (id=3) from refs/heads/main
Done.
maintenance page dismissed
```

If step 4 or 5 fails, the maintenance page stays up and the script prints the dismiss command with the variable names unexpanded. Run that command, after setting the variables, to take the page down. Check `curl $SITE_URL/healthz`: `"maintenance":true` means the page is up.

If step 3 gets 404 or 405, the server has no maintenance page. Rerun with `SKIP_MAINTENANCE=1`.

## Troubleshooting

- **`set PORTAINER_URL` (or similar):** the env vars aren't loaded. Check `direnv allow` or export them manually.
- **`stack env is missing: ...`:** add the named variables to the stack's environment in Portainer.
- **`stack '...' not found`:** `PORTAINER_STACK_NAME` must match the name in Portainer exactly.
- **`not git-backed`:** recreate the stack from the repository in Portainer.
- **`maintenance page request failed` or `could not reach`:** check `SITE_URL` and the Cloudflare Access service token.
- **TLS errors:** set `PORTAINER_INSECURE=1` for a self-signed cert, or use a trusted cert.
- **401/403:** the access token is wrong or expired.
- **Changes don't appear:** make sure you pushed to the branch the stack tracks.

## Security notes

- Keep the API token out of git. It grants full access to your Portainer.
- `curl` receives the token as a command-line argument, so other local users can see it in `ps` while the script runs. This is fine on a single-user machine.
