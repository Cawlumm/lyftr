#!/usr/bin/env python3
"""Sums up what ios-sim-proof.sh copied out of the simulator: the app's kept workout and native's files.

   ios-sim-state.py <folder with native/ and async-storage/>
"""
import hashlib
import json
import os
import sys

folder = sys.argv[1]


def kept(key):
    """One AsyncStorage value: short ones sit in the manifest, long ones in a file named by the key's md5."""
    base = os.path.join(folder, "async-storage")
    try:
        manifest = json.load(open(os.path.join(base, "manifest.json")))
    except (OSError, ValueError):
        return None
    if key not in manifest:
        return None
    if manifest[key] is not None:
        return manifest[key]
    try:
        return open(os.path.join(base, hashlib.md5(key.encode()).hexdigest())).read()
    except OSError:
        return None


def read(name):
    try:
        return open(os.path.join(folder, "native", name)).read()
    except OSError:
        return None


print("app: boot probe:", kept("lyftr_proof_boot"))
raw = kept("lyftr_active_session")
if raw is None:
    print("app: no workout kept")
else:
    session = json.loads(raw)
    print("app: workout", session.get("client_id"))
    for ex in session.get("exercises", []):
        marks = "".join("x" if s.get("completed") else "." for s in ex.get("sets", []))
        print("app:   %-12s %s" % (marks, ex.get("exercise", {}).get("name")))
    done = [s for ex in session.get("exercises", []) for s in ex.get("sets", []) if s.get("completed")]
    ids = [s.get("log_id") for s in done]
    print("app: sets done %d, log ids %d different, logged %d" % (len(done), len(set(ids)), len(session.get("logged") or [])))
    print("app: actions taken in:", session.get("applied_actions") or [], "up to seq", session.get("remote_seq"))
rest = kept("lyftr_rest")
print("app: rest kept:", rest)

snapshot = read("activity-snapshot.json")
if snapshot is None:
    print("native: no snapshot")
else:
    s = json.loads(snapshot)
    cur = s.get("current") or {}
    print("native: seq %s rev %s, in front: %s %s (%s), can_log %s, rest %s" % (
        s.get("seq"), s.get("rev"), cur.get("title"), cur.get("position"), cur.get("detail"), cur.get("can_log"), json.dumps(s.get("rest"))))
log = read("activity-actions.jsonl")
lines = [l for l in (log or "").splitlines() if l.strip()]
print("native: %d line(s) in the log" % len(lines))
for line in lines:
    print("native:   " + line)
print("native: seq file:", (read("activity-seq.txt") or "").strip())

# The alert at the end of a rest, as the system held it after the last change (RestAlarm.swift
# reads it back from the system and writes it down).
alarm = read("activity-alarm.json")
if alarm is None:
    print("alarm: no record")
else:
    a = json.loads(alarm)
    ends = ((json.loads(snapshot).get("rest") or {}).get("ends_at") if snapshot else None)
    pending = a.get("pending") or []
    choice = (json.loads(snapshot).get("rest_alert") if snapshot else None)
    print("alarm: allowed %s, asked %s, %d pending %s, sound %s, words %s, %s delivered" % (
        a.get("allowed"), a.get("asked"), len(pending), pending, a.get("sound") or "none", a.get("words") or [], a.get("delivered")))
    print("alarm: rest_alert %s" % choice)
    if len(pending) == 1 and ends is not None and pending[0] == ends:
        print("alarm: set for the end of the rest")
    elif not pending and ends is None:
        print("alarm: none, and no rest runs")
    elif not pending and choice == "off":
        print("alarm: none, switched off while a rest runs")
    else:
        print("alarm: DIFFERS from the rest (rest ends %s)" % ends)
