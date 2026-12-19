#!/usr/bin/env bash
# Redeploy a git-backed Portainer stack via the Portainer API: pull the latest commit of the
# stack's branch and re-run compose (which rebuilds the `app` image from source).
# Before the redeploy, waits for an idle site and puts up its maintenance page; after the
# redeploy, waits for /healthz and dismisses the page.
#
# Required env:
#   PORTAINER_URL        e.g. https://portainer.lan:9443
#   PORTAINER_API_KEY    Portainer: My account -> Access tokens
#   PORTAINER_STACK_NAME name of the stack in Portainer
#   SITE_URL             e.g. https://game.example.com (the admin and maintenance endpoints)
#   CF_ACCESS_CLIENT_ID      Cloudflare Access service token id
#   CF_ACCESS_CLIENT_SECRET  Cloudflare Access service token secret
# Optional env:
#   PORTAINER_INSECURE=1     skip TLS verification (self-signed cert)
#   PORTAINER_PULL_IMAGE=1   also pull newer base images (e.g. cloudflared:latest). Default 0:
#                            `app` is built locally, so there is nothing to pull for it.
#   PORTAINER_GIT_USER / PORTAINER_GIT_TOKEN
#                            only if the stack's git repo is private
#   SKIP_MAINTENANCE=1       skip the idle wait, the maintenance page, and its dismissal
#                            (required on the first run against a server without the page)
set -euo pipefail

: "${PORTAINER_URL:?set PORTAINER_URL}"
: "${PORTAINER_API_KEY:?set PORTAINER_API_KEY}"
: "${PORTAINER_STACK_NAME:?set PORTAINER_STACK_NAME}"
: "${SITE_URL:?set SITE_URL}"
: "${CF_ACCESS_CLIENT_ID:?set CF_ACCESS_CLIENT_ID}"
: "${CF_ACCESS_CLIENT_SECRET:?set CF_ACCESS_CLIENT_SECRET}"

base="${PORTAINER_URL%/}/api"
site="${SITE_URL%/}"
curl_opts=(--silent --show-error --fail-with-body -H "X-API-Key: ${PORTAINER_API_KEY}")
[[ "${PORTAINER_INSECURE:-}" == "1" ]] && curl_opts+=(--insecure)
site_opts=(--silent --show-error --max-time 20 -H "CF-Access-Client-Id: ${CF_ACCESS_CLIENT_ID}"
  -H "CF-Access-Client-Secret: ${CF_ACCESS_CLIENT_SECRET}" -H "X-Admin-Request: 1")
maintenance_up=0

stack=$(curl "${curl_opts[@]}" "$base/stacks" |
  jq -c --arg n "$PORTAINER_STACK_NAME" '[.[] | select(.Name == $n)] | first // empty')
[[ -n "$stack" ]] || {
  echo "stack '$PORTAINER_STACK_NAME' not found" >&2
  exit 1
}

if [[ "$(jq -r '.GitConfig == null' <<<"$stack")" == "true" ]]; then
  echo "stack '$PORTAINER_STACK_NAME' is not git-backed; the app builds from source, so recreate it from the repo" >&2
  exit 1
fi

stack_env_names=$(jq -r '(.Env // [])[].name' <<<"$stack")
missing_env=()
for name in SENTRY_DSN SENTRY_ISSUES_URL GOOGLE_CLIENT_ID RESEND_API_KEY RESEND_FROM SITE_URL; do
  grep -qx "$name" <<<"$stack_env_names" || missing_env+=("$name")
done
if (( ${#missing_env[@]} > 0 )); then
  echo "stack env is missing: ${missing_env[*]}" >&2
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

# Prints the dismiss command with the variable names escaped, so the secrets are never echoed.
print_dismiss_command() {
  echo "  curl --silent --show-error -X POST -H \"CF-Access-Client-Id: \$CF_ACCESS_CLIENT_ID\" -H \"CF-Access-Client-Secret: \$CF_ACCESS_CLIENT_SECRET\" -H \"X-Admin-Request: 1\" \"\$SITE_URL/admin/maintenance_page?dismiss=true\"" >&2
}

# Exits 1. When the maintenance page is up, first prints the command that takes it down.
fail() {
  echo "$1" >&2
  if (( maintenance_up == 1 )); then
    echo "deploy failed; maintenance page is still up. Dismiss with:" >&2
    print_dismiss_command
  fi
  exit 1
}

# Loops until the site is idle and the page is up. Exits 1 on any other status or after 30 min.
wait_for_idle_and_put_up_maintenance() {
  local deadline=$((SECONDS + 1800)) response code body active
  while true; do
    response=$(curl "${site_opts[@]}" -w '\n%{http_code}' -X POST \
      "$site/admin/maintenance_page?only_if_idle=true") || fail "could not reach $site"
    code=${response##*$'\n'}
    body=${response%$'\n'*}
    case "$code" in
      200)
        maintenance_up=1
        trap 'fail "interrupted"' INT TERM HUP
        return 0
        ;;
      424)
        active=$(jq -r '.active' <<<"$body") || fail "unexpected 424 body: $body"
        echo "waiting: $active game(s) active"
        ;;
      404|405)
        fail "server has no maintenance page yet; rerun with SKIP_MAINTENANCE=1"
        ;;
      *)
        fail "maintenance page request failed: HTTP $code: $body"
        ;;
    esac
    if (( SECONDS >= deadline )); then
      fail "gave up waiting for an idle site; maintenance page not put up"
    fi
    sleep 10
  done
}

# Polls /healthz until it returns 200. Exits through fail() after 5 min.
wait_for_healthz() {
  local deadline=$((SECONDS + 300)) code
  while true; do
    code=$(curl "${site_opts[@]}" -o /dev/null -w '%{http_code}' "$site/healthz") || code=000
    [[ "$code" == 200 ]] && return 0
    if (( SECONDS >= deadline )); then
      fail "/healthz did not return 200 within 5 min (last: HTTP $code)"
    fi
    sleep 5
  done
}

dismiss_maintenance() {
  local code
  code=$(curl "${site_opts[@]}" -o /dev/null -w '%{http_code}' -X POST \
    "$site/admin/maintenance_page?dismiss=true") || code=000
  [[ "$code" == 200 ]] || fail "dismiss failed: HTTP $code"
  maintenance_up=0
  echo "maintenance page dismissed"
}

if [[ "${SKIP_MAINTENANCE:-0}" != "1" ]]; then
  wait_for_idle_and_put_up_maintenance
fi

# Portainer stores an empty ReferenceName when the stack follows the repo's default branch.
git_source=$(jq -r '.GitConfig | "\(.URL) @ \(if (.ReferenceName // "") == "" then "default branch" else .ReferenceName end)"' <<<"$stack")
echo "Redeploying '$PORTAINER_STACK_NAME' (id=$id) from $git_source"
out=$(curl "${curl_opts[@]}" -X PUT -H 'Content-Type: application/json' -d "$body" \
  "$base/stacks/$id/git/redeploy?endpointId=$endpoint") || fail "redeploy request failed: $out"
deployed_commit=$(jq -r '.GitConfig.ConfigHash // empty' <<<"$out" 2>/dev/null) || deployed_commit=""
echo "Done.${deployed_commit:+ Deployed commit ${deployed_commit:0:12}.}"

wait_for_healthz

if [[ "${SKIP_MAINTENANCE:-0}" != "1" ]]; then
  dismiss_maintenance
fi
