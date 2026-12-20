#!/usr/bin/env bash
# Makes the permanent signing key for Couch Chaos. Android only installs an update over an app that was
# signed with the same key, so every build must use this one key from now on.
#
# Run it ONCE and keep the files somewhere safe (if the key is lost, everybody has to uninstall and
# reinstall the app once). Then add two repository secrets on GitHub
# (Settings > Secrets and variables > Actions > New repository secret):
#
#   COUCHCHAOS_KEYSTORE_B64       = the whole contents of COUCHCHAOS_KEYSTORE_B64.txt
#   COUCHCHAOS_KEYSTORE_PASSWORD  = the contents of COUCHCHAOS_KEYSTORE_PASSWORD.txt
#
# With the GitHub CLI logged in, "tools/make-keystore.sh --set" adds both secrets for you.
set -euo pipefail
cd "$(dirname "$0")/.."
KS="couchchaos.keystore"
[ -e "$KS" ] && { echo "$KS already exists, not overwriting it."; exit 1; }
PASS="$(head -c 96 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias couchchaos -keyalg RSA -keysize 2048 \
  -validity 36500 -storepass "$PASS" -keypass "$PASS" -dname "CN=Couch Chaos, O=Couch Chaos" >/dev/null 2>&1
base64 < "$KS" | tr -d '\n' > COUCHCHAOS_KEYSTORE_B64.txt
printf '%s' "$PASS" > COUCHCHAOS_KEYSTORE_PASSWORD.txt
if [ "${1:-}" = "--set" ]; then
  gh secret set COUCHCHAOS_KEYSTORE_B64 < COUCHCHAOS_KEYSTORE_B64.txt
  gh secret set COUCHCHAOS_KEYSTORE_PASSWORD < COUCHCHAOS_KEYSTORE_PASSWORD.txt
  echo "Both secrets added. Keep $KS and the two .txt files safe."
else
  echo "Made $KS, COUCHCHAOS_KEYSTORE_B64.txt and COUCHCHAOS_KEYSTORE_PASSWORD.txt."
  echo "Add the two secrets on GitHub, then keep all three files safe. Never commit them."
fi
