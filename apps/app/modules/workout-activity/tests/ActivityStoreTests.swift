import Foundation

// The native half's own tests: no Xcode project, no simulator. The macOS runner compiles the three
// pure files with this one and runs the result (.github/workflows/ios-sim.yml):
//   swiftc -parse-as-library ios/ActivitySnapshot.swift ios/SnapshotPatch.swift ios/ActivityStore.swift ios/RestAlarmPlan.swift tests/ActivityStoreTests.swift
//   ./ActivityStoreTests packages/shared/src/utils/remoteActions.fixtures.json
// The numbers are the cases of the plan; jest runs the same ones against the TypeScript.

struct FixtureCase: Decodable {
  let name: String
  let snapshot: ActivitySnapshot
  let action: RemoteAction
  let expected: ActivitySnapshot
}
struct Fixtures: Decodable { let cases: [FixtureCase] }

final class Tally: @unchecked Sendable { var failures = 0 }
let tally = Tally()
func check(_ ok: Bool, _ what: String) {
  if ok {
    print("ok    \(what)")
  } else {
    tally.failures += 1
    print("FAIL  \(what)")
  }
}

let t0: Int64 = 1_800_000_000_000
let labels = ActivityLabels(undo: "Undo", done: "Done", add_rest: "+30 s", skip_rest: "Skip", rest: "Rest", rest_over: "Rest over", paused: "Paused", next: "Next", open_to_continue: "Open", all_done: "All done")
func target(_ uid: String, rest: Int = 120, canLog: Bool = true) -> ActivityTarget {
  ActivityTarget(set_uid: uid, title: "Bench press", detail: "80 kg × 8", position: "Set 1 of 3", position_short: "1/3", rest_after_sec: rest, can_log: canLog)
}
func published(session: String = "s1", finished: Bool = false, canLog: Bool = true) -> ActivitySnapshot {
  ActivitySnapshot(
    schema: 1, session_id: session, rev: 1, seq: nil, finished: finished, started_at: t0, name: "Push",
    current: target("a1", canLog: canLog), upcoming: [target("a2"), target("a3", rest: 0)], open_beyond: 0, last_done: nil, rest: nil, rest_step_sec: 30, labels: labels)
}

final class Clock: @unchecked Sendable { var ms: Int64 = t0 + 1000 }
final class Drawn: @unchecked Sendable {
  var count = 0
  var last: ActivitySnapshot?
  var linesWhenDrawn: [Int] = []
}

func scratch() -> URL {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("activity-tests-\(UUID().uuidString)", isDirectory: true)
  try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}
func lines(_ dir: URL) -> Int {
  let text = (try? String(contentsOf: dir.appendingPathComponent("activity-actions.jsonl"), encoding: .utf8)) ?? ""
  return text.split(separator: "\n").count
}
func store(_ dir: URL, _ clock: Clock, _ drawn: Drawn) -> ActivityStore {
  ActivityStore(directory: dir, now: { Date(timeIntervalSince1970: Double(clock.ms) / 1000) }) { snapshot in
    drawn.count += 1
    drawn.last = snapshot
    drawn.linesWhenDrawn.append(lines(dir))
  }
}

@main
struct ActivityStoreTests {
  static func main() async {
    // 20. The moment a card goes stale is never in the past.
    var old = published()
    check(staleMoment(old, nowMs: t0 + 60_000) == t0 + 8 * 3600 * 1000, "20. no rest, nothing named: eight hours after the start")
    old.stale_at = t0 + 30 * 60_000
    check(staleMoment(old, nowMs: t0 + 60_000) == t0 + 30 * 60_000, "20. the moment the app named, while it is ahead")
    check(staleMoment(old, nowMs: t0 + 135 * 60_000) == t0 + 135 * 60_000 + 1000, "20. a workout left for hours: a second from now, not a past date")
    check(staleMoment(old, nowMs: t0 + 9 * 3600 * 1000) > t0 + 9 * 3600 * 1000, "20. after the eight hours too")
    // 14. The fixtures both sides run.
    let path = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "remoteActions.fixtures.json"
    do {
      let fixtures = try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: URL(fileURLWithPath: path)))
      check(fixtures.cases.count >= 8, "14. the fixtures file has its cases (\(fixtures.cases.count))")
      for c in fixtures.cases {
        check(SnapshotPatch.apply(c.action, to: c.snapshot) == c.expected, "14. \(c.name)")
      }
    } catch {
      check(false, "14. the fixtures file reads: \(error)")
    }

    // 16. Two perform() calls with the same render_seq: one line in the log.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      let seq = await s.current()!.drawnSeq
      let first = await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      let second = await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      check(first && !second, "16. the first press is written, the second with the same render_seq is not")
      check(lines(dir) == 1, "16. one line in the log")
      let now = await s.current()!
      check(now.current?.set_uid == "a2" && now.rest?.after_set_uid == "a1" && now.rest?.ends_at == clock.ms + 120_000, "16. the snapshot moved on once, with the rest of the set done")
      check(now.rest?.rest_id == "s1:\(seq):set_done:rest", "16. the rest is named after the press")
      check(drawn.last == now, "16. what was drawn is what is kept")
    }

    // A wrong press is taken back where it was made, once.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      let first = await s.current()!.drawnSeq
      let early = await s.press(kind: "undo", sessionId: "s1", renderSeq: first)
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: first)
      let second = await s.current()!.drawnSeq
      // The button that came under the finger with the redraw: not meant, not taken.
      clock.ms += 300
      let slipped = await s.press(kind: "undo", sessionId: "s1", renderSeq: second)
      check(!slipped && lines(dir) == 1, "a press within half a second after a done is dropped")
      clock.ms += 300
      let undone = await s.press(kind: "undo", sessionId: "s1", renderSeq: second)
      let now = await s.current()!
      let again = await s.press(kind: "undo", sessionId: "s1", renderSeq: now.drawnSeq)
      let log = await s.actions()
      check(!early && undone && !again && lines(dir) == 2, "undo: nothing to take back before a tick, one line after it, none for a second undo")
      check(log.last?.kind == "undo" && log.last?.log_id == "s1:\(first):set_done", "undo: the line names the tick it takes back")
      check(now.current?.set_uid == "a1" && now.upcoming.first?.set_uid == "a2" && now.rest == nil && now.last_done == nil, "undo: the set is in front again and its rest is gone")
    }

    // 21. The rest has run out and nothing redrew the card: its buttons are still there and still
    // mean something. No set is logged by any of it.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      let ends = clock.ms + 120_000
      // Five seconds after the end: more rest starts a rest of that length from the press.
      clock.ms = ends + 5000
      let more = await s.press(kind: "rest_add", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      var now = await s.current()!
      let log = await s.actions()
      check(more && lines(dir) == 2, "21. more rest five seconds after the end is written down")
      check(now.rest?.ends_at == ends + 5000 + 30_000 && now.rest?.duration_sec == 30 && now.rest?.after_set_uid == "a1", "21. and starts a rest of that length from the press")
      check(log.last?.kind == "rest_add" && log.last?.set_uid == "a1" && log.last?.delta_sec == 30, "21. the line names the set the rest follows")
      check(log.last?.rest_ends_at == ends && log.last?.rest_duration_sec == 120, "21. and the rest as it was at the press")
      // The old button again, before the redraw: refused, never counted twice.
      let old = await s.press(kind: "rest_add", sessionId: "s1", renderSeq: now.drawnSeq - 1)
      check(!old && lines(dir) == 2, "21. more rest on the button of the card before is refused")
      // More rest again on the new card, at once: the buttons did not move, so it counts.
      clock.ms += 200
      let again = await s.press(kind: "rest_add", sessionId: "s1", renderSeq: now.drawnSeq)
      now = await s.current()!
      check(again && now.rest?.ends_at == ends + 5000 + 60_000 && now.rest?.duration_sec == 60, "21. more rest twice in a row adds twice")
      // That rest runs out too. Skip ends it; the tap that follows lands where "done" came up.
      clock.ms = ends + 5000 + 60_000 + 5000
      let skipped = await s.press(kind: "rest_skip", sessionId: "s1", renderSeq: now.drawnSeq)
      now = await s.current()!
      check(skipped && now.rest == nil && now.current?.set_uid == "a2", "21. skip five seconds after the end ends the rest")
      clock.ms += 150
      let slipped = await s.press(kind: "set_done", sessionId: "s1", renderSeq: now.drawnSeq)
      clock.ms += 150
      let second = await s.press(kind: "rest_skip", sessionId: "s1", renderSeq: now.drawnSeq)
      let after = await s.current()!
      let kinds = await s.actions().map { $0.kind }
      check(!slipped && !second && after.current?.set_uid == "a2", "21. a second tap right after a skip is dropped: no set is logged")
      check(kinds == ["set_done", "rest_add", "rest_add", "rest_skip"] && lines(dir) == 4, "21. one tick in the log, the one that was meant")
      // Half a second on, "done" is meant again.
      clock.ms += 400
      let meant = await s.press(kind: "set_done", sessionId: "s1", renderSeq: after.drawnSeq)
      check(meant, "21. after the half second the button counts again")
    }

    // 22. The alert at the end of a rest follows the snapshot and nothing else.
    do {
      var s = published()
      check(RestAlarmRule.plan(for: nil, nowMs: t0) == nil, "22. no workout: no alert")
      check(RestAlarmRule.plan(for: s, nowMs: t0) == nil, "22. no rest: no alert")
      s.rest = ActivityRest(rest_id: "r1", ends_at: t0 + 60_000, duration_sec: 60, after_set_uid: "a0", paused_remaining_ms: nil)
      let plan = RestAlarmRule.plan(for: s, nowMs: t0)
      check(plan == RestAlarmPlan(firesAt: t0 + 60_000, title: "Rest over", sound: false, sessionId: "s1"), "22. a running rest: an alert at its end, the title only, a vibration")
      var loud = s
      loud.rest_alert = "sound"
      check(RestAlarmRule.plan(for: loud, nowMs: t0)?.sound == true, "22. asked for, the sound comes with it")
      var buzz = s
      buzz.rest_alert = "vibrate"
      check(RestAlarmRule.plan(for: buzz, nowMs: t0)?.sound == false, "22. vibrate: no sound")
      var none = s
      none.rest_alert = "off"
      check(RestAlarmRule.plan(for: none, nowMs: t0) == nil, "22. off: no alert")
      check(RestAlarmRule.plan(for: s, nowMs: t0 + 59_500) == nil && RestAlarmRule.plan(for: s, nowMs: t0 + 61_000) == nil, "22. at the end and after it: no alert")
      var finished = s
      finished.finished = true
      check(RestAlarmRule.plan(for: finished, nowMs: t0) == nil, "22. a finished workout: no alert")
      var paused = s
      paused.rest = ActivityRest(rest_id: "r1", ends_at: nil, duration_sec: 60, after_set_uid: "a0", paused_remaining_ms: 20_000)
      check(RestAlarmRule.plan(for: paused, nowMs: t0) == nil, "22. a paused rest: no alert")
      var last = s
      last.current = nil
      check(RestAlarmRule.plan(for: last, nowMs: t0)?.title == "Rest over", "22. nothing in front: the same alert")
      // Set by a tick on the card, moved by more rest, removed by skip and by undo: through the store.
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let st = store(dir, clock, drawn)
      await st.publish(published(), ackedSeq: 0)
      await st.press(kind: "set_done", sessionId: "s1", renderSeq: await st.current()!.drawnSeq)
      let set = RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms)
      check(set?.firesAt == clock.ms + 120_000, "22. a tick on the card sets it at the end of its rest")
      clock.ms += 5000
      await st.press(kind: "rest_add", sessionId: "s1", renderSeq: await st.current()!.drawnSeq)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms)?.firesAt == (set?.firesAt ?? 0) + 30_000, "22. more rest moves it")
      await st.press(kind: "rest_skip", sessionId: "s1", renderSeq: await st.current()!.drawnSeq)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "22. skip removes it")
      clock.ms += 1000
      await st.press(kind: "set_done", sessionId: "s1", renderSeq: await st.current()!.drawnSeq)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) != nil, "22. the next tick sets it again")
      clock.ms += 1000
      await st.press(kind: "undo", sessionId: "s1", renderSeq: await st.current()!.drawnSeq)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "22. undo removes it")
      await st.end()
      check(drawn.last == nil && RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "22. an ended workout removes it")
    }

    // 17. A stale render_seq, a finished snapshot, another session_id, past 8 h: no line.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      let none = await s.press(kind: "set_done", sessionId: "s1", renderSeq: 1)
      check(!none && lines(dir) == 0, "17. no snapshot: no line")
      await s.publish(published(), ackedSeq: 0)
      let seq = await s.current()!.drawnSeq
      let stale = await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq + 3)
      let other = await s.press(kind: "set_done", sessionId: "someone-else", renderSeq: seq)
      let noRest = await s.press(kind: "rest_skip", sessionId: "s1", renderSeq: seq)
      let unknown = await s.press(kind: "finish", sessionId: "s1", renderSeq: seq)
      clock.ms = t0 + 8 * 3600 * 1000 + 1
      let late = await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      check(!stale && !other && !noRest && !unknown && !late && lines(dir) == 0, "17. stale render_seq, another session, no rest, unknown kind, past 8 h: no line")
      clock.ms = t0 + 1000
      await s.publish(published(finished: true), ackedSeq: 0)
      let finished = await s.press(kind: "set_done", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      check(!finished && lines(dir) == 0, "17. a finished snapshot: no line")
      await s.publish(published(canLog: false), ackedSeq: 0)
      let blind = await s.press(kind: "set_done", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      check(!blind && lines(dir) == 0, "17. a set that must not be logged blind: no line")
    }

    // 18. publish(acked_seq) while a later action is in the log: it stays, and the snapshot shows it.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      let first = await s.current()!.drawnSeq
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: first)
      clock.ms += 5000
      let second = await s.current()!.drawnSeq
      await s.press(kind: "rest_add", sessionId: "s1", renderSeq: second)
      // JavaScript had read only the first press when it published: a1 done, resting, a2 in front.
      var fromJs = published()
      fromJs.rev = 2
      fromJs.current = target("a2")
      fromJs.upcoming = [target("a3", rest: 0)]
      fromJs.rest = ActivityRest(rest_id: "s1:\(first):set_done:rest", ends_at: t0 + 1000 + 120_000, duration_sec: 120, after_set_uid: "a1", paused_remaining_ms: nil)
      let waiting = await s.publish(fromJs, ackedSeq: first)
      let kept = await s.actions()
      let now = await s.current()!
      check(waiting && kept.count == 1 && kept.first?.kind == "rest_add" && lines(dir) == 1, "18. the later press stays in the log")
      check(now.rest?.ends_at == t0 + 1000 + 150_000 && now.rest?.duration_sec == 150, "18. and the stored snapshot shows it")
      check(now.drawnSeq > second, "18. the count never goes back")
      let again = await s.publish(fromJs, ackedSeq: second)
      check(!again && lines(dir) == 0, "18. once taken in, it is forgotten")
    }

    // 19. The append is on disk before the activity is redrawn; a restart finds the line.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      let seq = await s.current()!.drawnSeq
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      check(drawn.linesWhenDrawn.last == 1, "19. the line was on disk when the redraw was asked for")
      let restarted = store(dir, clock, Drawn())
      let found = await restarted.actions()
      let shown = await restarted.current()
      check(found.count == 1 && found.first?.id == "s1:\(seq):set_done" && found.first?.set_uid == "a1", "19. after a restart the line is there")
      check(shown?.current?.set_uid == "a2", "19. and so is the snapshot it led to")
      let twice = await restarted.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      check(!twice && lines(dir) == 1, "19. the old button still counts once after a restart")
      await restarted.end()
      let after = await restarted.actions()
      check(after.isEmpty && lines(dir) == 0, "an ended workout leaves no log")
      await restarted.publish(published(), ackedSeq: 0)
      let next = await restarted.current()!.drawnSeq
      check(next > seq + 1, "a workout brought back never reuses a count (\(next) after \(seq))")
    }

    // 24. The choice for the end of a rest stays with the workout: a snapshot that names none
    // keeps it, through a press and a restart; off removes the alert at once; another workout
    // starts without it.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      var first = published()
      first.rest_alert = "off"
      await s.publish(first, ackedSeq: 0)
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      check(drawn.last?.rest != nil && RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "24. off: a tick on the card starts a rest and sets no alert")
      // The app starts with nobody looking and has not read the choice.
      let restarted = store(dir, clock, drawn)
      var unread = await restarted.current()!
      unread.rest_alert = nil
      await restarted.publish(unread, ackedSeq: 0)
      let kept = await restarted.current()?.rest_alert
      check(kept == "off" && RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "24. a snapshot that names no choice keeps the one held")
      var on = await restarted.current()!
      on.rest_alert = "vibrate"
      await restarted.publish(on, ackedSeq: 0)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms)?.sound == false, "24. switched to vibrate, the running rest gets its alert")
      var off = on
      off.rest_alert = "off"
      await restarted.publish(off, ackedSeq: 0)
      check(RestAlarmRule.plan(for: drawn.last, nowMs: clock.ms) == nil, "24. switched off, the pending alert goes at once")
      var other = published()
      other.session_id = "s2"
      await restarted.publish(other, ackedSeq: 0)
      let fresh = await restarted.current()?.rest_alert
      check(fresh == nil, "24. another workout does not inherit it")
    }

    // 25. The app starts and tells the picture that is already held: the card keeps its number,
    // so the press that woke the app still counts when JavaScript was first. A picture that
    // differs gets a new number as before.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      let shown = await s.current()!
      let restarted = store(dir, clock, drawn)
      var again = shown
      again.rev = 1
      again.seq = nil
      await restarted.publish(again, ackedSeq: 0)
      let kept = await restarted.current()!.drawnSeq
      check(kept == shown.drawnSeq, "25. the same picture told again keeps the card's number")
      let taken = await restarted.press(kind: "set_done", sessionId: "s1", renderSeq: shown.drawnSeq)
      check(taken, "25. the press that woke the app counts after JavaScript told its picture")
      var other = await restarted.current()!
      other.name = "Another name"
      let before = other.drawnSeq
      await restarted.publish(other, ackedSeq: 0)
      let after = await restarted.current()!.drawnSeq
      check(after > before, "25. a picture that differs gets a new number")
    }

    // 26. The rest has run out with the app stopped. A press wakes the app, and JavaScript, which
    // leaves a rest that is over out of its picture, is first: the card keeps its number and its
    // rest, so the late "+15 s" counts. With anything else changed it is a new picture.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      var resting = published()
      resting.rest = ActivityRest(rest_id: "r1", ends_at: clock.ms + 60_000, duration_sec: 60, after_set_uid: "a0", paused_remaining_ms: nil)
      await s.publish(resting, ackedSeq: 0)
      let shown = await s.current()!
      var without = shown
      without.rev = 1
      without.seq = nil
      without.rest = nil
      without.stale_at = clock.ms + 900_000
      let early = store(dir, clock, drawn)
      await early.publish(without, ackedSeq: 0)
      let earlySeq = await early.current()!.drawnSeq
      check(earlySeq > shown.drawnSeq, "26. a rest that still runs, left out, is a new picture")

      let dir2 = scratch(), drawn2 = Drawn()
      let s2 = store(dir2, clock, drawn2)
      await s2.publish(resting, ackedSeq: 0)
      let shown2 = await s2.current()!
      clock.ms += 80_000
      let restarted = store(dir2, clock, drawn2)
      var over = without
      over.stale_at = clock.ms + 900_000
      await restarted.publish(over, ackedSeq: 0)
      let held = await restarted.current()!
      check(held.drawnSeq == shown2.drawnSeq && held.rest?.rest_id == "r1", "26. a rest that is over, left out by the app, keeps the card's number and its rest")
      let taken = await restarted.press(kind: "rest_add", sessionId: "s1", renderSeq: shown2.drawnSeq)
      check(taken, "26. the late +15 s that woke the app counts after JavaScript told its picture")
      // The app alive: it ends the rest itself and says so in a later picture of the same process.
      let dir3 = scratch(), clock3 = Clock(), drawn3 = Drawn()
      let alive = store(dir3, clock3, drawn3)
      var resting3 = published()
      resting3.rest = ActivityRest(rest_id: "r1", ends_at: clock3.ms + 60_000, duration_sec: 60, after_set_uid: "a0", paused_remaining_ms: nil)
      await alive.publish(resting3, ackedSeq: 0)
      let shown3 = await alive.current()!
      clock3.ms += 80_000
      var ended = shown3
      ended.seq = nil
      ended.rest = nil
      await alive.publish(ended, ackedSeq: 0)
      let gone = await alive.current()!
      check(gone.drawnSeq > shown3.drawnSeq && gone.rest == nil, "26. an app that is alive and ends the rest gets its card without the rest")
      // A paused rest has no end: left out, it is a new picture.
      let dir4 = scratch(), drawn4 = Drawn()
      let p1 = store(dir4, clock, drawn4)
      var paused = published()
      paused.rest = ActivityRest(rest_id: "r1", ends_at: nil, duration_sec: 60, after_set_uid: "a0", paused_remaining_ms: 20_000)
      await p1.publish(paused, ackedSeq: 0)
      let shown4 = await p1.current()!
      let p2 = store(dir4, clock, drawn4)
      var unpaused = shown4
      unpaused.seq = nil
      unpaused.rest = nil
      await p2.publish(unpaused, ackedSeq: 0)
      let after4 = await p2.current()!.drawnSeq
      check(after4 > shown4.drawnSeq, "26. a paused rest, left out, is a new picture")
      var other = over
      other.name = "Another name"
      let dir5 = scratch(), drawn5 = Drawn()
      let third = store(dir5, clock, drawn5)
      await third.publish(shown2, ackedSeq: 0)
      let before = await third.current()!.drawnSeq
      let thirdAgain = store(dir5, clock, drawn5)
      await thirdAgain.publish(other, ackedSeq: 0)
      let after = await thirdAgain.current()!.drawnSeq
      check(after > before, "26. with something else changed it is a new picture")
    }

    // 27. JavaScript's answer to a press may be told only when the next press wakes the app. It
    // differs in what native does not patch, and the buttons act on what they acted on: the card
    // keeps its number, so that press counts. An answer that moves a button is a new picture.
    do {
      let dir = scratch(), clock = Clock(), drawn = Drawn()
      let s = store(dir, clock, drawn)
      await s.publish(published(), ackedSeq: 0)
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: await s.current()!.drawnSeq)
      clock.ms += 1000
      let pressed = await s.current()!.drawnSeq
      await s.press(kind: "rest_add", sessionId: "s1", renderSeq: pressed)
      let card = await s.current()!
      var answer = card
      answer.seq = nil
      answer.rev = card.rev + 1
      answer.stale_at = clock.ms + 900_000
      await s.publish(answer, ackedSeq: pressed)
      let held = await s.current()!
      check(held.drawnSeq == card.drawnSeq && held.stale_at == answer.stale_at, "27. the answer to +15 s keeps the card's number and shows what the app says")
      let old = await s.press(kind: "rest_add", sessionId: "s1", renderSeq: pressed)
      check(!old, "27. the button +15 s was pressed on still does not count twice")
      let skipped = await s.press(kind: "rest_skip", sessionId: "s1", renderSeq: card.drawnSeq)
      check(skipped, "27. skip on the card drawn after +15 s counts after the app's answer")
      let after = await s.current()!
      var moved = after
      moved.seq = nil
      moved.current = target("b1")
      await s.publish(moved, ackedSeq: card.drawnSeq)
      let other = await s.current()!.drawnSeq
      check(other > after.drawnSeq, "27. an answer with another set in front is a new picture")
    }

    // 23. The unit the card was written in stays with the snapshot: through a press, a restart
    // of the process and the file, and it goes with the workout.
    do {
      let dir = scratch(), clock = Clock()
      let s = store(dir, clock, Drawn())
      var first = published()
      first.weight_unit = "kg"
      await s.publish(first, ackedSeq: 0)
      let seq = await s.current()!.drawnSeq
      await s.press(kind: "set_done", sessionId: "s1", renderSeq: seq)
      let afterPress = await s.current()?.weight_unit
      check(afterPress == "kg", "23. a press keeps the card's unit")
      let restarted = store(dir, clock, Drawn())
      let afterRestart = await restarted.current()?.weight_unit
      check(afterRestart == "kg", "23. a restart finds the card's unit")
      let old = try! JSONDecoder().decode(ActivitySnapshot.self, from: JSONEncoder().encode(published()))
      check(old.weight_unit == nil, "23. a snapshot without a unit reads as none")
      await restarted.end()
      let afterEnd = await restarted.current()?.weight_unit
      check(afterEnd == nil, "23. an ended workout leaves no unit")
    }

    print(tally.failures == 0 ? "all passed" : "\(tally.failures) failed")
    exit(tally.failures == 0 ? 0 : 1)
  }
}
