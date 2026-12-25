#!/usr/bin/env python3
"""Classify changed paths for the pull-request test matrix."""
import subprocess
import sys

def changed_paths(base, head):
    if base and set(base) != {"0"}:
        revisions = [f"{base}...{head}"]
    else:
        revisions = [f"{head}^", head]
    result = subprocess.run(
        ["git", "diff", "--name-only", *revisions],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout.splitlines()

def matches(path, prefixes=(), exact=()):
    return path in exact or any(path.startswith(prefix) for prefix in prefixes)

def main():
    base, head, output_path = sys.argv[1:4]
    paths = changed_paths(base, head)
    groups = {
        "all": "tools/tests/test.mjs" in paths,
        "game": any(matches(path, ("src/data/", "src/game/", "src/ai/", "tools/checks/", "tools/tests/combat/"), (
            "src/anticheat.js", "src/net-p2p.js", "src/models/ai-brain.json",
            "tools/tests/combat-test.mjs", "tools/tests/rollback-test.mjs",
            "tools/tests/netplay-test.mjs", "tools/tests/anticheat-test.mjs",
            "tools/tests/ai-lingque-test.mjs", "tools/tests/test.mjs",
        )) for path in paths),
        "ai": any(matches(path, ("src/ai/", "tools/ai/", "src/models/", "src/data/heroes/"), (
            "tools/tests/test-ai.mjs", "tools/tests/ai-tactics-test.mjs",
        )) for path in paths),
        "cloud": any(matches(path, ("src/cloud/", "cloudflare/", "src/game/05-ui/24-account", "src/game/05-ui/19-progress-02-", "src/game/24-account", "src/game/19-progress-02-"), (
            "tools/tests/cloud-test.mjs", "tools/tests/sync-test.mjs",
            "tools/tests/world-test.mjs", "tools/tests/test.mjs",
        )) for path in paths),
        "economy": any(matches(path, ("src/armory", "src/cloud/", "cloudflare/", "src/game/05-ui/19-progress-03-", "src/game/19-progress-03-"), (
            "src/anticheat.js", "tools/tests/econ-test.mjs", "tools/tests/test.mjs",
        )) for path in paths),
        "worker": any(matches(path, ("src/cloud/", "src/armory/", "cloudflare/"), (
            "src/armory-core.js",
            "tools/tests/predeploy-check.mjs", "tools/tests/world-test.mjs",
            "tools/tests/rollback-test.mjs", "tools/tests/test.mjs", "tools/build.py",
        )) for path in paths),
        "browser": any(matches(path, ("src/data/", "src/game/", "src/styles/", "src/pages/", "src/armory/", "tools/audits/"), (
            "src/page.html", "src/style.css", "src/social.js",
            "index.html", "tools/build.py", "tools/tests/test.mjs",
        )) for path in paths),
        "offline": any(matches(path, ("src/qfx/", "src/data/", "src/game/", "src/ai/", "src/pages/", "assets/"), (
            "bladeshadow-offline.html", "tools/build.py", "tools/tests/rollback-test.mjs",
            "tools/tests/test.mjs",
        )) for path in paths),
    }
    with open(output_path, "a", encoding="utf-8") as output:
        for name, enabled in groups.items():
            output.write(f"{name}={'true' if enabled else 'false'}\n")

if __name__ == "__main__":
    main()
