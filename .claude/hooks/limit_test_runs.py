#!/usr/bin/env python3
"""Block a test command once it has run LIMIT times since the user's last message."""
import json, os, re, sys, tempfile

LIMIT = 2
# A test command at the start of a line or after ; & | ( - not one merely mentioned in a grep or a message.
TEST = re.compile(
    r"(?:^|[;&|(\n])\s*(?:(?:do|then|time|timeout\s+\S+|\w+=\S*)\s+)*"
    r"((?:python3?\s+(?:-\S+\s+)*(?:\S*/)?(?:runall\.py|tests?/\S+\.py|pytest\b)"
    r"|pytest\b|npm\s+(?:run\s+)?(?:test\b|t\b)|(?:npx\s+)?vitest\b|node\s+--test\b)[^|;&>\n)]*)")

data = json.load(sys.stdin)
state = os.path.join(tempfile.gettempdir(), f"test-runs-{data['session_id']}.json")

if data["hook_event_name"] == "UserPromptSubmit":   # new message: start again
    if os.path.exists(state):
        os.remove(state)
    sys.exit(0)

match = TEST.search(data["tool_input"].get("command", ""))
if not match:
    sys.exit(0)

key = re.sub(r"\s\d$", "", match[1])                # drop the 2 of "2>&1"
key = " ".join(key.split())
counts = {}
if os.path.exists(state):
    with open(state) as f:
        counts = json.load(f)

if counts.get(key, 0) >= LIMIT:
    print(f"'{key}' has already run {LIMIT} times since the user's last message. "
          "Stop re-running it: report the current result and ask how to proceed.",
          file=sys.stderr)
    sys.exit(2)                                     # 2 = block, stderr goes to Claude

counts[key] = counts.get(key, 0) + 1
with open(state, "w") as f:
    json.dump(counts, f)
