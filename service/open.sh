#!/bin/sh
# Set the service up at Cloudflare, once: GITHUB_ID=… GOOGLE_ID=… WRANGLER=… open.sh
# It asks for no secret. Afterwards the owner enters GITHUB_SECRET and GOOGLE_SECRET with `wrangler secret put`, and until then no login works.
set -eu
cd "$(dirname "$0")"; : "${GITHUB_ID:?}" "${GOOGLE_ID:?}"; w="${WRANGLER:-wrangler}"
if grep -q to-be-made wrangler.jsonc; then
  id="$("$w" d1 create den-publish | grep -oE '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}' | head -1)"
  [ -n "$id" ] || { echo "Cloudflare made no database"; exit 1; }
  sed -i.old "s/to-be-made/$id/" wrangler.jsonc && rm wrangler.jsonc.old
  "$w" d1 execute den-publish --remote --yes --file schema.sql
  "$w" r2 bucket create den-inbox
fi
# The keeper's token stays on this machine, and Cloudflare gets its hash.
token="$HOME/.config/rat/den.keeper"
[ -s "$token" ] || (umask 077; printf 'keep_%s' "$(openssl rand -hex 32)" > "$token")
"$w" deploy --var "GITHUB_ID:$GITHUB_ID" --var "GOOGLE_ID:$GOOGLE_ID"
printf %s "$(shasum -a 256 < "$token" | cut -d' ' -f1)" | "$w" secret put KEEPER_HASH
