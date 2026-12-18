#!/usr/bin/env bash
# Makes the signing key that lets new builds install over old ones (no uninstalling).
# Run it ONCE, keep the .jks file somewhere safe, and add the four values it prints as GitHub
# repository secrets (Settings > Secrets and variables > Actions). If you have the GitHub CLI
# logged in, pass --set and it adds them for you.
#
#   tools/make-keystore.sh [--set]
set -euo pipefail
OUT="couchchaos-release.jks"
[ -e "$OUT" ] && { echo "$OUT already exists, not overwriting it."; exit 1; }
PASS="$(head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
keytool -genkeypair -keystore "$OUT" -storetype PKCS12 -alias couchchaos -keyalg RSA -keysize 2048 \
  -validity 36500 -storepass "$PASS" -keypass "$PASS" -dname "CN=Couch Chaos, O=Couch Chaos" >/dev/null 2>&1
B64="$(base64 < "$OUT" | tr -d '\n')"
if [ "${1:-}" = "--set" ]; then
  printf '%s' "$B64"  | gh secret set CC_KEYSTORE_BASE64
  printf '%s' "$PASS" | gh secret set CC_KEYSTORE_PASSWORD
  printf '%s' "couchchaos" | gh secret set CC_KEY_ALIAS
  printf '%s' "$PASS" | gh secret set CC_KEY_PASSWORD
  echo "Secrets added. Keep $OUT safe: it is the only copy of your signing key."
else
  echo "Created $OUT. Add these four repository secrets:"
  echo "  CC_KEYSTORE_PASSWORD = $PASS"
  echo "  CC_KEY_PASSWORD      = $PASS"
  echo "  CC_KEY_ALIAS         = couchchaos"
  echo "  CC_KEYSTORE_BASE64   = (contents of $OUT.b64, written next to it)"
  printf '%s' "$B64" > "$OUT.b64"
fi
