# Cloudflare Artifacts Git remote plan

This runbook adds Cloudflare Artifacts as a secondary Git remote for this repository. GitHub remains
the source of truth for pull requests and review; Artifacts is used to dogfood Git storage and,
later, push-driven Cloudflare automation.

## Target

| Setting | Value |
| --- | --- |
| Cloudflare account | `ec027944a657240cd4fd5266eb6e62cc` (`Alfacinha`) |
| Namespace | `default` |
| Repository | `cloudflare-os` |
| Initial source | `https://github.com/deloreyj/cloudflare-os` |
| Default branch | `main` |
| Local remote | `artifacts` |

`default` follows the Artifacts recommendation to begin with one stable namespace. Namespaces are
created implicitly when their first repository is created.

## Prerequisites

- Artifacts is enabled for the target account.
- Wrangler is authenticated to the target account with `artifacts:write` permission.
- `jq` and Git's `osxkeychain` credential helper are installed.
- The personal GitHub fork is public so Artifacts can import it over HTTPS.

Confirm access without changing anything:

```sh
export CLOUDFLARE_ACCOUNT_ID=ec027944a657240cd4fd5266eb6e62cc
pnpm exec wrangler artifacts namespaces list --json
```

## Provision the repository

Import the complete `main` history from the personal fork. Omitting `depth` avoids a shallow import.
The API response contains a short-lived initial repository token, so keep it in a protected temporary
file even though the setup below does not use that token.

```sh
set -eu
umask 077

export CLOUDFLARE_ACCOUNT_ID=ec027944a657240cd4fd5266eb6e62cc
export ARTIFACTS_NAMESPACE=default
export ARTIFACTS_REPO=cloudflare-os
export ARTIFACTS_BASE_URL="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/artifacts/namespaces/$ARTIFACTS_NAMESPACE"

CF_API_TOKEN="$(pnpm exec wrangler auth token --json | jq -er '.token')"
IMPORT_JSON="$(mktemp)"
TOKEN_JSON="$(mktemp)"
trap 'rm -f "$IMPORT_JSON" "$TOKEN_JSON"' EXIT

curl --fail-with-body --silent --show-error \
  --request POST "$ARTIFACTS_BASE_URL/repos/$ARTIFACTS_REPO/import" \
  --header "Authorization: Bearer $CF_API_TOKEN" \
  --header 'Content-Type: application/json' \
  --data '{
    "url": "https://github.com/deloreyj/cloudflare-os",
    "branch": "main",
    "read_only": false
  }' > "$IMPORT_JSON"

jq -e '.success == true' "$IMPORT_JSON" >/dev/null
ARTIFACTS_REMOTE="$(jq -er '.result.remote' "$IMPORT_JSON")"
```

If the import call reports that the repository already exists, inspect it rather than deleting or
recreating it:

```sh
pnpm exec wrangler artifacts repos get "$ARTIFACTS_REPO" \
  --namespace "$ARTIFACTS_NAMESPACE" --json
```

## Issue and store a Git token

Repository tokens, not Cloudflare API tokens, authenticate Git operations. Issue a write token with
a 90-day lifetime. The maximum supported lifetime is one year; 90 days limits exposure while
remaining practical for local development.

```sh
curl --fail-with-body --silent --show-error \
  --request POST "$ARTIFACTS_BASE_URL/tokens" \
  --header "Authorization: Bearer $CF_API_TOKEN" \
  --header 'Content-Type: application/json' \
  --data "{\"repo\":\"$ARTIFACTS_REPO\",\"scope\":\"write\",\"ttl\":7776000}" \
  > "$TOKEN_JSON"

jq -e '.success == true' "$TOKEN_JSON" >/dev/null
ARTIFACTS_TOKEN="$(jq -er '.result.plaintext' "$TOKEN_JSON")"
ARTIFACTS_TOKEN_SECRET="${ARTIFACTS_TOKEN%%\?expires=*}"
ARTIFACTS_HOST="${ARTIFACTS_REMOTE#https://}"
ARTIFACTS_HOST="${ARTIFACTS_HOST%%/*}"
ARTIFACTS_PATH="${ARTIFACTS_REMOTE#https://$ARTIFACTS_HOST/}"
```

Keep the remote URL free of credentials. Configure path-scoped credential lookup and save only the
Basic-auth password in macOS Keychain. Artifacts ignores the non-empty username `x`.

```sh
git remote add artifacts "$ARTIFACTS_REMOTE"
git config --local credential.useHttpPath true
git config --local "credential.${ARTIFACTS_REMOTE}.username" x

printf 'protocol=https\nhost=%s\npath=%s\nusername=x\npassword=%s\n\n' \
  "$ARTIFACTS_HOST" "$ARTIFACTS_PATH" "$ARTIFACTS_TOKEN_SECRET" |
  git credential approve

unset CF_API_TOKEN ARTIFACTS_TOKEN ARTIFACTS_TOKEN_SECRET
```

Do not place the token in the remote URL, repository files, shell history, or committed Git config.
Cloudflare recommends bearer `http.extraHeader` authentication for one-off local commands; Keychain
is used here because this is a persistent remote and Artifacts also supports HTTP Basic auth.

## Verify and seed branches

The server-side import seeds `main`. Verify it, then push the current development branch explicitly.
Do not change the branch's GitHub upstream.

```sh
GIT_TERMINAL_PROMPT=0 git ls-remote artifacts >/dev/null
git fetch artifacts

test "$(git rev-parse artifacts/main)" = "$(git rev-parse fork/main)"

git push artifacts "HEAD:refs/heads/$(git branch --show-current)"
git fetch artifacts

test "$(git rev-parse HEAD)" = \
  "$(git rev-parse "artifacts/$(git branch --show-current)")"
```

For later branches, push explicitly after pushing to GitHub:

```sh
git push artifacts HEAD
```

Keep this explicit initially. Automatically coupling GitHub and Artifacts pushes would make an
Artifacts beta outage disrupt the pull-request workflow.

## Token rotation

Before the 90-day token expires:

1. Issue a replacement write token with the command above.
2. Run `git credential approve` again with the replacement token secret.
3. Verify `GIT_TERMINAL_PROMPT=0 git ls-remote artifacts`.
4. Revoke the previous token from the Artifacts dashboard or REST API.

The full token contains an `?expires=<unix_seconds>` suffix. Basic authentication uses only the
secret before that suffix.

## Rollback

Removing the local integration does not affect GitHub:

```sh
REMOTE="$(git remote get-url artifacts)"
HOST="${REMOTE#https://}"
HOST="${HOST%%/*}"
PATH_PART="${REMOTE#https://$HOST/}"

printf 'protocol=https\nhost=%s\npath=%s\nusername=x\n\n' "$HOST" "$PATH_PART" |
  git credential reject

git remote remove artifacts
```

Revoke active repository tokens in the dashboard. Delete the Artifacts repository only if its
stored history is no longer wanted.

## Deferred dogfooding

Treat push automation as a separate change after the remote proves reliable. Artifacts can emit
`artifacts.repo.pushed` events, and Cloudflare Workflows with `@cloudflare/ci` can use those events
to run build, test, lint, and deployment steps. Do not combine that CI experiment with initial
remote provisioning.

## References

- [Artifacts namespaces](https://developers.cloudflare.com/artifacts/concepts/namespaces/)
- [Artifacts REST API](https://developers.cloudflare.com/artifacts/api/rest-api/)
- [Artifacts Git protocol](https://developers.cloudflare.com/artifacts/api/git-protocol/)
- [Wrangler Artifacts commands](https://developers.cloudflare.com/workers/wrangler/commands/artifacts/)
- [Build and deploy on push](https://developers.cloudflare.com/artifacts/guides/build-and-deploy-on-push/)
