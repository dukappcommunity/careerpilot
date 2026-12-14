#!/bin/sh
# Manage which GitHub account commits in this clone. Settings are stored in .git/config only (never committed).
#   scripts/git-identity.sh setup <primary-email> <secondary-email> [name]   one-time, per clone
#   scripts/git-identity.sh primary | secondary                                switch the commit identity
#   scripts/git-identity.sh status                                             show the current identity
set -e
cd "$(git rev-parse --show-toplevel)"
case "$1" in
  setup)
    [ -n "$2" ] && [ -n "$3" ] || { echo "Usage: $0 setup <primary-email> <secondary-email> [name]"; exit 1; }
    git config --local careerpilot.primaryEmail "$2"
    git config --local careerpilot.secondaryEmail "$3"
    [ -n "$4" ] && git config --local user.name "$4"
    git config --local user.email "$2"
    git config --local core.hooksPath .githooks
    chmod +x .githooks/* 2>/dev/null || true
    echo "✓ Primary <$2> is the default for commits in this clone; hooks enabled."
    ;;
  primary|secondary)
    email="$(git config --get "careerpilot.${1}Email")"
    [ -n "$email" ] || { echo "Run '$0 setup' first."; exit 1; }
    git config --local user.email "$email"
    echo "✓ Now committing as the $1 account <$email>."
    ;;
  status|"")
    echo "Commit identity: $(git config user.name) <$(git config user.email)>"
    echo "Primary:   $(git config --get careerpilot.primaryEmail || echo 'not set')"
    echo "Secondary: $(git config --get careerpilot.secondaryEmail || echo 'not set')"
    echo "Hooks:     $(git config --get core.hooksPath || echo 'not enabled')"
    ;;
  *) echo "Usage: $0 setup|primary|secondary|status"; exit 1 ;;
esac
