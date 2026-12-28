#!/usr/bin/env python3
"""Where the Live Activity's buttons are on the screen, from `maestro hierarchy`.

Inside the activity the system reports each element in the activity's own coordinates, so a tap
by text lands in the wrong place. This adds the activity's position and prints one line a button:
key, x, y (points, screen coordinates), size. A button is listed under its identifier
("id:la-done": words change with the design and the language, identifiers do not) and under its
label, for the case that the system does not hand identifiers through.

   ios-sim-locate.py <hierarchy.json>
   ios-sim-locate.py <hierarchy.json> --text "Always Allow"   # outside the activity: prints x,y
"""
import json
import re
import sys


def box(node):
    m = re.match(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", node.get("attributes", {}).get("bounds", ""))
    return tuple(int(v) for v in m.groups()) if m else None


def activities(node, out):
    if node.get("attributes", {}).get("resource-id") == "activity-content-view":
        out.append(node)
        return
    for child in node.get("children", []):
        activities(child, out)


def labelled(node, out):
    attributes = node.get("attributes", {})
    text = attributes.get("accessibilityText", "")
    if text.strip() and box(node):
        out.append((text.strip(), box(node)))
    identifier = attributes.get("resource-id", "")
    if identifier.startswith("la-") and box(node):
        out.append(("id:" + identifier, box(node)))
    for child in node.get("children", []):
        labelled(child, out)


def anywhere(node, wanted, out):
    attributes = node.get("attributes", {})
    if wanted in (attributes.get("accessibilityText", "").strip(), attributes.get("text", "").strip()) and box(node):
        out.append(box(node))
    for child in node.get("children", []):
        anywhere(child, wanted, out)


if len(sys.argv) > 3 and sys.argv[2] == "--text":
    boxes = []
    anywhere(json.load(open(sys.argv[1])), sys.argv[3], boxes)
    if boxes:
        x1, y1, x2, y2 = min(boxes, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
        print("%d,%d" % ((x1 + x2) // 2, (y1 + y2) // 2))
    sys.exit(0)


found = []
activities(json.load(open(sys.argv[1])), found)
for activity in found:
    origin = box(activity)
    if not origin:
        continue
    width, height = origin[2] - origin[0], origin[3] - origin[1]
    nodes = []
    labelled(activity, nodes)
    best = {}
    for text, (x1, y1, x2, y2) in nodes:
        # Only what is reported in the activity's own coordinates, and the largest box a label has:
        # the button, not the word inside it.
        if x2 > width or y2 > height:
            continue
        area = (x2 - x1) * (y2 - y1)
        if text not in best or area > best[text][0]:
            best[text] = (area, origin[0] + (x1 + x2) // 2, origin[1] + (y1 + y2) // 2, x2 - x1, y2 - y1)
    for text, (_, x, y, w, h) in best.items():
        print("%s\t%d\t%d\t%dx%d" % (text, x, y, w, h))
