#!/bin/sh
# Installs kg0 from npm on macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/KOUSHIKG04/kg0/main/install.sh | sh
set -eu

fail() {
  echo "kg0: $1" >&2
  exit 1
}

# Everything is in a function so a partly downloaded script does nothing.
main() {
  command -v node >/dev/null 2>&1 || fail "Node.js 20 or newer is required. Get it from https://nodejs.org"
  command -v npm >/dev/null 2>&1 || fail "npm is required. It comes with Node.js: https://nodejs.org"

  major=$(node -p 'process.versions.node.split(".")[0]')
  [ "$major" -ge 20 ] || fail "Node.js 20 or newer is required, found $(node -v). Update it from https://nodejs.org"

  echo "Installing kg0..."
  npm install -g @koushikg04/kg0 || fail "npm could not install kg0. If this is a permissions error, run it without installing: npx @koushikg04/kg0"

  echo
  echo "kg0 is installed. Open a project folder and run: kg0"
  command -v kg0 >/dev/null 2>&1 || echo "If the command is not found, add $(npm prefix -g)/bin to your PATH."
}

main
