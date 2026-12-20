#!/usr/bin/env bash
# Ship the working tree to your server and restart the service. Run from the repo root (see docs/SERVER.md).
# Never ships .env, data/, node_modules, git history, PEM files (pem/) or local agent settings (.claude/).
set -euo pipefail
# The server: DEPLOY_HOST=root@your-server, or that value in deploy/.host (git ignores it).
HOST=${DEPLOY_HOST:-$(cat "$(dirname "$0")/.host" 2>/dev/null || true)}
[ -n "$HOST" ] || { echo "Set DEPLOY_HOST=root@your-server or write it into deploy/.host" >&2; exit 1; }
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm-%r@%h-%p" -o ControlPersist=10m)

# The strategist's game knowledge follows FoxLeague's manual: say so when it is behind (only on a computer
# that has a FoxLeague checkout next to this folder). A reminder, never a stop.
if [ -d ../next-foxleague/.git ]; then npm run -s cli -- manual-status || true; fi

# Root runs files of this folder (agentctl.sh, the systemd unit), so the code is root's and the service user only reads
# it (SEC-59). A server set up before that has it as the service user's: taken back here, before root writes into it.
ssh "${SSH_OPTS[@]}" "$HOST" "bash -s" <<'REMOTE'
set -euo pipefail
chown root:root /opt/foxleague-agent
chmod 755 /opt/foxleague-agent
cd /opt/foxleague-agent
if [ -L app ]; then echo "/opt/foxleague-agent/app is a link, not a folder: nothing was deployed. Look at where it points, remove the link and deploy again." >&2; exit 1; fi
mkdir -p app
chown -R root:root /opt/foxleague-agent/app
chmod -R go-w /opt/foxleague-agent/app
REMOTE
# --checksum: a file the service user could write until now is compared by what it holds, not by its size and time.
rsync -az --checksum --no-owner --no-group --delete -e "ssh ${SSH_OPTS[*]}" \
  --exclude node_modules --exclude data --exclude '.env' --exclude '.env.*' --exclude .git --exclude '*.pem' --exclude pem --exclude .node --exclude .claude --exclude site \
  ./ "$HOST:/opt/foxleague-agent/app/"
RESTART=1
[ "${1:-}" = "--no-restart" ] && RESTART=0
ssh "${SSH_OPTS[@]}" "$HOST" "RESTART=$RESTART bash -s" <<'REMOTE'
set -euo pipefail
# Read by the service user through its group, written by root alone.
readable() { chmod -R u+rwX,g+rX,go-w "$1"; chown -R root:foxleague-agent "$1"; }
readable /opt/foxleague-agent/app
cd /opt/foxleague-agent/app
# npm runs as the service user in a folder of its own. What it made is root's before it takes the place of the old
# dependencies, which stay when npm fails.
work=$(mktemp -d /opt/foxleague-agent/.npm-XXXXXX)
trap 'rm -rf "$work"' EXIT
install -m 644 package.json package-lock.json "$work/"
chown foxleague-agent:foxleague-agent "$work"
(cd "$work" && sudo -u foxleague-agent env PATH=/opt/foxleague-agent/node/bin:/usr/bin:/bin HOME="$work" npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)
chown root:root "$work"
if [ -L "$work/node_modules" ] || [ ! -d "$work/node_modules" ]; then echo "npm left no node_modules folder: the old dependencies stay and nothing was restarted." >&2; exit 1; fi
readable "$work/node_modules"
if [ -e node_modules ]; then mv node_modules "$work/old"; fi
mv "$work/node_modules" node_modules
# The systemd unit follows the repository's copy.
if ! cmp -s deploy/foxleague-agent.service /etc/systemd/system/foxleague-agent.service; then
  install -m 644 deploy/foxleague-agent.service /etc/systemd/system/foxleague-agent.service
  systemctl daemon-reload
fi
if [ "$RESTART" = 1 ]; then systemctl restart foxleague-agent; fi
systemctl --no-pager --lines=0 status foxleague-agent | head -3 || true
REMOTE
# Agents added in the server's dashboard get their PEM file here, on this computer (never on the server).
if grep -q '^AGENT_MNEMONIC=' .env 2>/dev/null; then "$(dirname "$0")/sync-pems.sh" || echo "PEM sync skipped (see above)"; fi
