#!/bin/zsh
set -eu
cd "${0:A:h}/../backend"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
echo "FleetMind AI · Private local password reset"
node --import tsx scripts/reset-local-password.js
