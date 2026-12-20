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
# The dependencies come next, before anything is copied (R1220E-4). npm installs them from this checkout's lock file as
# the service user, in a folder of its own, with a cache of that user that outlives the deploy: npm checks every archive
# against the lock file's hash and a warm cache needs no registry. What it made is root's and waits beside the code.
# When npm fails nothing was copied: the server keeps the code and the dependencies that run and nothing is restarted.
sendfile() { printf "base64 -d > \"\$work/%s\" <<'FOXAGENT_B64_END'\n" "$1"; base64 < "$1"; printf 'FOXAGENT_B64_END\n'; }
{
  cat <<'REMOTE'
set -euo pipefail
# Read by the service user through its group, written by root alone. Root takes it first: the service user may still
# own it and could give its group write again between a chmod and the chown that hands that group the code.
readable() { chown -R root:root "$1"; chmod -R u+rwX,g+rX,go-w "$1"; chown -R root:foxleague-agent "$1"; }
chown root:root /opt/foxleague-agent
chmod 755 /opt/foxleague-agent
cd /opt/foxleague-agent
# A link left here by code of the service user would hand root's folders to it below (R131A-2).
for name in app .npm; do
  if [ -L "$name" ]; then echo "/opt/foxleague-agent/$name is a link, not a folder: nothing was deployed. Look at where it points, remove the link and deploy again." >&2; exit 1; fi
done
mkdir -p app
# The service user reads its code from here on, also code copied with files only their owner could read (R131A-1).
readable /opt/foxleague-agent/app
# npm's cache: the service user's, outside the code (where npm kept it when its HOME was this folder).
install -d -o foxleague-agent -g foxleague-agent -m 700 /opt/foxleague-agent/.npm
rm -rf /opt/foxleague-agent/.deps-next
work=$(mktemp -d /opt/foxleague-agent/.npm-XXXXXX)
trap 'rm -rf "$work"' EXIT
REMOTE
  sendfile package.json
  sendfile package-lock.json
  cat <<'REMOTE'
chmod 644 "$work/package.json" "$work/package-lock.json"
chown foxleague-agent:foxleague-agent "$work"
if ! (cd "$work" && sudo -u foxleague-agent env PATH=/opt/foxleague-agent/node/bin:/usr/bin:/bin HOME="$work" npm ci --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline --cache /opt/foxleague-agent/.npm --loglevel=error); then
  echo "npm could not install the dependencies: nothing was copied or restarted and the server runs what it ran. Deploy again when npm can reach its registry." >&2
  exit 1
fi
chown root:root "$work"
if [ -L "$work/node_modules" ] || [ ! -d "$work/node_modules" ]; then echo "npm left no node_modules folder: nothing was copied or restarted." >&2; exit 1; fi
readable "$work/node_modules"
mkdir -m 755 /opt/foxleague-agent/.deps-next
mv "$work/node_modules" /opt/foxleague-agent/.deps-next/node_modules
REMOTE
} | ssh "${SSH_OPTS[@]}" "$HOST" "bash -s"
# --checksum: a file the service user could write until now is compared by what it holds, not by its size and time.
rsync -az --checksum --no-owner --no-group --delete -e "ssh ${SSH_OPTS[*]}" \
  --exclude node_modules --exclude data --exclude '.env' --exclude '.env.*' --exclude .git --exclude '*.pem' --exclude pem --exclude .node --exclude .claude --exclude site \
  ./ "$HOST:/opt/foxleague-agent/app/"
RESTART=1
[ "${1:-}" = "--no-restart" ] && RESTART=0
ssh "${SSH_OPTS[@]}" "$HOST" "RESTART=$RESTART bash -s" <<'REMOTE'
set -euo pipefail
readable() { chown -R root:root "$1"; chmod -R u+rwX,g+rX,go-w "$1"; chown -R root:foxleague-agent "$1"; }
readable /opt/foxleague-agent/app
cd /opt/foxleague-agent/app
# The dependencies installed before the copy take the place of the old ones.
next=/opt/foxleague-agent/.deps-next
if [ -L "$next" ] || [ -L "$next/node_modules" ] || [ ! -d "$next/node_modules" ]; then echo "The dependencies installed before the copy are gone (another deploy at the same time?): nothing was restarted. Deploy again before anything restarts the service." >&2; exit 1; fi
old=$(mktemp -d /opt/foxleague-agent/.old-XXXXXX)
trap 'rm -rf "$old"' EXIT
if [ -e node_modules ]; then mv node_modules "$old/"; fi
mv "$next/node_modules" node_modules
rmdir "$next"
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
