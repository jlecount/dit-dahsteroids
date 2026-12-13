#!/usr/bin/env bash
# Redeploy a git-backed Portainer stack via the Portainer API: pull the latest commit of the
# stack's branch and re-run compose (which rebuilds the `app` image from source).
#
# Required env:
#   PORTAINER_URL        e.g. https://portainer.lan:9443
#   PORTAINER_API_KEY    Portainer: My account -> Access tokens
#   PORTAINER_STACK_NAME name of the stack in Portainer
# Optional env:
#   PORTAINER_INSECURE=1     skip TLS verification (self-signed cert)
#   PORTAINER_PULL_IMAGE=1   also pull newer base images (e.g. cloudflared:latest). Default 0:
#                            `app` is built locally, so there is nothing to pull for it.
#   PORTAINER_GIT_USER / PORTAINER_GIT_TOKEN
#                            only if the stack's git repo is private
set -euo pipefail

: "${PORTAINER_URL:?set PORTAINER_URL}"
: "${PORTAINER_API_KEY:?set PORTAINER_API_KEY}"
: "${PORTAINER_STACK_NAME:?set PORTAINER_STACK_NAME}"

base="${PORTAINER_URL%/}/api"
curl_opts=(--silent --show-error --fail-with-body -H "X-API-Key: ${PORTAINER_API_KEY}")
[[ "${PORTAINER_INSECURE:-}" == "1" ]] && curl_opts+=(--insecure)

stack=$(curl "${curl_opts[@]}" "$base/stacks" |
  jq -c --arg n "$PORTAINER_STACK_NAME" '[.[] | select(.Name == $n)] | first // empty')
[[ -n "$stack" ]] || { echo "stack '$PORTAINER_STACK_NAME' not found" >&2; exit 1; }

if [[ "$(jq -r '.GitConfig == null' <<<"$stack")" == "true" ]]; then
  echo "stack '$PORTAINER_STACK_NAME' is not git-backed; the app builds from source, so recreate it from the repo" >&2
  exit 1
fi

id=$(jq -r .Id <<<"$stack")
endpoint=$(jq -r .EndpointId <<<"$stack")

body=$(jq -n \
  --argjson env "$(jq -c '.Env // []' <<<"$stack")" \
  --arg ref "$(jq -r '.GitConfig.ReferenceName' <<<"$stack")" \
  --arg user "${PORTAINER_GIT_USER:-}" \
  --arg tok "${PORTAINER_GIT_TOKEN:-}" \
  --argjson pull "$([[ "${PORTAINER_PULL_IMAGE:-0}" == "1" ]] && echo true || echo false)" \
  '{env:$env, prune:true, pullImage:$pull, repositoryReferenceName:$ref}
   + (if $tok != "" then {repositoryAuthentication:true, repositoryUsername:$user, repositoryPassword:$tok}
      else {repositoryAuthentication:false} end)')

echo "Redeploying '$PORTAINER_STACK_NAME' (id=$id) from $(jq -r .GitConfig.ReferenceName <<<"$stack")"
curl "${curl_opts[@]}" -X PUT -H 'Content-Type: application/json' -d "$body" \
  "$base/stacks/$id/git/redeploy?endpointId=$endpoint" >/dev/null
echo "Done."
