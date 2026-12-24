#!/bin/sh
# Exercise only the candidate. No host sockets, host paths, published ports or service network.
set -eu
image=$1
arch=$2
docker run --rm -i --network none --platform "linux/$arch" --entrypoint node "$image" - "$arch" production < extension/verify-runtime.cjs
id=$(docker run -d --cap-drop ALL --security-opt no-new-privileges --read-only --network none --platform "linux/$arch" --tmpfs /run/guest-services --tmpfs /var/lib/docketeer:mode=0700 "$image")
trap 'docker rm -f "$id" >/dev/null' EXIT
docker exec "$id" node -e '
  const http = require("node:http");
  const deadline = Date.now() + 15000;
  function ready() {
    const req = http.get({socketPath: "/run/guest-services/backend.sock", path: "/api/package-smoke"}, res => {
      res.resume();
      if (res.statusCode !== 404) process.exitCode = 1;
    });
    req.setTimeout(2000, () => req.destroy(new Error("timeout")));
    req.on("error", err => {
      if (Date.now() >= deadline) { console.error(err.message); process.exitCode = 1; }
      else setTimeout(ready, 150);
    });
  }
  ready();'
docker stop --time 10 "$id" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}' "$id")" = 0
