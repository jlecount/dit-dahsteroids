# Portainer redeploy

`redeploy.sh` manually redeploys a git-backed Portainer stack through the Portainer API. Portainer pulls the latest commit of the stack's branch and re-runs compose, which rebuilds the `app` image from source. It does not run automatically, so run it after you push.

## Prerequisites

- `bash`, `curl`, and `jq` installed locally.
- A Portainer stack created from this Git repository ("Repository" build method). The script refuses stacks that aren't git-backed, because `app` uses `build: context: ..` and the image exists only locally.
- A Portainer API access token: **My account → Access tokens → Add access token**.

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

A convenient setup is a git-ignored `.envrc` in the repo root, loaded by [direnv](https://direnv.net/):

```sh
export PORTAINER_URL=https://portainer.lan:9443
export PORTAINER_API_KEY=ptr_xxxxxxxx
export PORTAINER_STACK_NAME=dit-dahsteroids
export PORTAINER_INSECURE=1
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
2. Aborts if the stack has no git config.
3. Calls `PUT /api/stacks/{id}/git/redeploy` with the stack's existing environment variables, the same branch, and `prune: true` (removes services no longer in the compose file).

## Troubleshooting

- **`set PORTAINER_URL` (or similar):** the env vars aren't loaded. Check `direnv allow` or export them manually.
- **`stack '...' not found`:** `PORTAINER_STACK_NAME` must match the name in Portainer exactly.
- **`not git-backed`:** recreate the stack from the repository in Portainer.
- **TLS errors:** set `PORTAINER_INSECURE=1` for a self-signed cert, or use a trusted cert.
- **401/403:** the access token is wrong or expired.
- **Changes don't appear:** make sure you pushed to the branch the stack tracks.

## Security notes

- Keep the API token out of git. It grants full access to your Portainer.
- `curl` receives the token as a command-line argument, so other local users can see it in `ps` while the script runs. This is fine on a single-user machine.
