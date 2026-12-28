import Foundation

// The native half of the protocol in docs/guides/live-activity.md. It owns two files in the app's
// own container: the snapshot it draws from and the log of presses JavaScript has not yet taken in.
// It never changes the workout. One actor, so a press and a publish cannot interleave.
public actor ActivityStore {
  public typealias Redraw = @Sendable (ActivitySnapshot?) async -> Void

  static let eightHoursMs: Int64 = 8 * 3600 * 1000

  /// After a "done", a "skip" or an "undo" the buttons change under the finger; a press this soon
  /// after one is dropped. "More rest" leaves the buttons where they are, so it does not start
  /// the half second; a second press counts once the card has been redrawn (the old button's
  /// render_seq is refused, never counted twice).
  static let settleMs: Int64 = 500

  private let directory: URL
  private let now: @Sendable () -> Date
  private let redraw: Redraw
  private var snapshot: ActivitySnapshot?
  private var log: [RemoteAction] = []
  // Never goes back, also not when a workout ends: an action id is made from it and must not come twice.
  private var seq: Int = 0
  private var loaded = false
  /// When the last press that changes the buttons was taken: the button that lands under the same finger right after it is not meant.
  private var settledAt: Int64?
  private var drawing: Task<Void, Never>?

  public init(directory: URL, now: @escaping @Sendable () -> Date = { Date() }, redraw: @escaping Redraw) {
    self.directory = directory
    self.now = now
    self.redraw = redraw
  }

  private var snapshotURL: URL { directory.appendingPathComponent("activity-snapshot.json") }
  private var logURL: URL { directory.appendingPathComponent("activity-actions.jsonl") }
  private var seqURL: URL { directory.appendingPathComponent("activity-seq.txt") }

  private static var writing: Data.WritingOptions {
    // A locked phone must be able to write: the button works on the lock screen.
    #if os(iOS)
    return [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
    return [.atomic]
    #endif
  }

  private func load() {
    if loaded { return }
    loaded = true
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    if let data = try? Data(contentsOf: snapshotURL) {
      snapshot = try? JSONDecoder().decode(ActivitySnapshot.self, from: data)
    }
    if let text = try? String(contentsOf: logURL, encoding: .utf8) {
      // A line cut short by a kill is not an action: it was never shown as done either.
      log = text.split(separator: "\n").compactMap { try? JSONDecoder().decode(RemoteAction.self, from: Data($0.utf8)) }
    }
    if let text = try? String(contentsOf: seqURL, encoding: .utf8), let kept = Int(text.trimmingCharacters(in: .whitespacesAndNewlines)) {
      seq = kept
    }
    seq = max(seq, snapshot?.drawnSeq ?? 0, log.map { $0.seq }.max() ?? 0)
  }

  private func saveSnapshot() {
    seq = max(seq, snapshot?.drawnSeq ?? 0)
    try? Data(String(seq).utf8).write(to: seqURL, options: Self.writing)
    guard let snapshot, let data = try? JSONEncoder().encode(snapshot) else {
      try? FileManager.default.removeItem(at: snapshotURL)
      return
    }
    try? data.write(to: snapshotURL, options: Self.writing)
  }

  private func rewriteLog() {
    if log.isEmpty {
      try? FileManager.default.removeItem(at: logURL)
      return
    }
    let lines = log.compactMap { try? JSONEncoder().encode($0) }.map { String(decoding: $0, as: UTF8.self) }
    try? Data((lines.joined(separator: "\n") + "\n").utf8).write(to: logURL, options: Self.writing)
  }

  // The line is on disk when this returns, or the press did not happen.
  private func append(_ action: RemoteAction) -> Bool {
    guard let data = try? JSONEncoder().encode(action) else { return false }
    if !FileManager.default.fileExists(atPath: logURL.path) {
      guard (try? Data().write(to: logURL, options: Self.writing)) != nil else { return false }
    }
    guard let handle = try? FileHandle(forWritingTo: logURL) else { return false }
    defer { try? handle.close() }
    do {
      try handle.seekToEnd()
      try handle.write(contentsOf: data + Data("\n".utf8))
      try handle.synchronize()
    } catch {
      return false
    }
    log.append(action)
    return true
  }

  // Redraws run one after another and each draws what is newest then, so the last one always wins.
  private func draw() async {
    let before = drawing
    let task = Task {
      await before?.value
      await self.redraw(self.current())
    }
    drawing = task
    await task.value
  }

  public func current() -> ActivitySnapshot? {
    load()
    return snapshot
  }

  public func actions() -> [RemoteAction] {
    load()
    return log
  }

  /// Whether this process has told a picture yet (see publish: the rest that has run out).
  private var hasPublished = false

  /// A button was pressed. True when the press was written down; false when it was refused, in
  /// which case nothing was written and the activity was only redrawn.
  @discardableResult
  public func press(kind: String, sessionId: String, renderSeq: Int) async -> Bool {
    load()
    let at = Int64((now().timeIntervalSince1970 * 1000).rounded())
    if let settledAt, at >= settledAt, at - settledAt < Self.settleMs {
      await draw()
      return false
    }
    guard let action = makeAction(kind: kind, sessionId: sessionId, renderSeq: renderSeq, at: at), let shown = snapshot else {
      await draw()
      return false
    }
    guard append(action) else {
      await draw()
      return false
    }
    snapshot = SnapshotPatch.apply(action, to: shown)
    let moves = kind != RemoteAction.restAdd
    if moves { settledAt = at }
    saveSnapshot()
    await draw()
    // The half second counts from when the new buttons were handed to the system, not from the
    // press: a slow redraw must not let the next tap through. (That the card is on screen by
    // then is not known; this narrows the gap, it does not close it.)
    if moves { settledAt = max(at, Int64((now().timeIntervalSince1970 * 1000).rounded())) }
    return true
  }

  private func makeAction(kind: String, sessionId: String, renderSeq: Int, at: Int64) -> RemoteAction? {
    guard let shown = snapshot, !shown.finished, shown.session_id == sessionId, shown.drawnSeq == renderSeq else { return nil }
    // The system ends an activity after eight hours; a button on what is left of it does nothing.
    guard at <= shown.started_at + Self.eightHoursMs else { return nil }
    var action = RemoteAction(
      id: SnapshotPatch.actionId(sessionId: sessionId, renderSeq: renderSeq, kind: kind), seq: renderSeq, kind: kind,
      session_id: sessionId, set_uid: nil, rest_id: nil, delta_sec: nil, log_id: nil, base_rev: shown.rev, at: at)
    switch kind {
    case RemoteAction.setDone:
      guard let target = shown.current, target.can_log else { return nil }
      action.set_uid = target.set_uid
    case RemoteAction.restAdd, RemoteAction.restSkip:
      // Also after the rest has run out: the buttons are still on the card until it is redrawn.
      guard let rest = shown.rest, rest.ends_at != nil else { return nil }
      action.rest_id = rest.rest_id
      if kind == RemoteAction.restAdd {
        action.delta_sec = shown.rest_step_sec
        // The set the rest follows: the app may have dropped the rest by the time it reads this.
        action.set_uid = rest.after_set_uid
        action.rest_ends_at = rest.ends_at
        action.rest_duration_sec = rest.duration_sec
      }
    case RemoteAction.undo:
      guard let last = shown.last_done else { return nil }
      action.log_id = last.log_id
    default:
      return nil
    }
    return action
  }

  /// JavaScript shows the workout as it now is, and says which presses it has taken in. Those are
  /// forgotten; a press that came later is applied on top, so it is neither lost nor undone on
  /// screen. Returns whether such a press is still waiting.
  @discardableResult
  public func publish(_ next: ActivitySnapshot, ackedSeq: Int) async -> Bool {
    load()
    let firstOfProcess = !hasPublished
    hasPublished = true
    let before = log.count
    log.removeAll { $0.seq <= ackedSeq }
    // This picture is JavaScript's answer to presses.
    let answers = log.count != before
    if answers { rewriteLog() }
    var drawn = next
    // A start of the app that has not read the choice for the end of a rest names none: the one
    // held for this workout stands, so an alert that was switched off is not set again.
    if drawn.rest_alert == nil, snapshot?.session_id == drawn.session_id { drawn.rest_alert = snapshot?.rest_alert }
    // The picture that is already held, told again (the app has started and says what it knows):
    // the card keeps its number. A press wakes the app, and JavaScript may tell its picture
    // before that press is handed in; with a new number the press was for a card that no longer
    // counted and was dropped (simulator run 52040486310).
    if let held = snapshot, !log.contains(where: { $0.session_id == drawn.session_id }) {
      var same = drawn
      same.seq = held.seq
      same.rev = held.rev
      // A rest that has run out, left out by the app when it starts: the card still shows it
      // ("Rest over", with "+15 s" on it), and the press that woke the app is for that card.
      // With a new number the late "+15 s" did nothing (simulator run 52070647432). Only the
      // rest and what follows from it may differ; anything else is a new picture. Only for the
      // first picture a process tells: an app that is alive and ends the rest itself (six
      // seconds after the end, or on "Skip") must get its card without the rest.
      let nowMs = Int64((now().timeIntervalSince1970 * 1000).rounded())
      if firstOfProcess, same.rest == nil, let end = held.rest?.ends_at, end <= nowMs {
        same.rest = held.rest
        same.stale_at = held.stale_at
        same.stale_label = held.stale_label
        same.stale_since = held.stale_since
      }
      if same == held {
        await draw()
        return !log.isEmpty
      }
      // The answer to a press that native has already drawn. It is never field for field the
      // same (the stale sentence counts from the new end of the rest), and it may be told only
      // when the next press wakes the app: with a new number that press did nothing
      // (simulator run 52175861682, "Skip" after "+15 s"). The buttons still act on what they
      // acted on, so the card keeps its number and shows what JavaScript says.
      if answers, Self.sameButtons(drawn, held) {
        drawn.seq = held.seq
        snapshot = drawn
        saveSnapshot()
        await draw()
        return !log.isEmpty
      }
    }
    seq += 1
    drawn.seq = seq
    for late in log where late.session_id == drawn.session_id {
      drawn = SnapshotPatch.apply(late, to: drawn)
    }
    snapshot = drawn
    saveSnapshot()
    await draw()
    return !log.isEmpty
  }

  /// Whether every button of one card does to the other what it says: the same set for "done",
  /// the same rest for "+15 s" and "skip", the same tick for "undo".
  private static func sameButtons(_ a: ActivitySnapshot, _ b: ActivitySnapshot) -> Bool {
    a.session_id == b.session_id && a.finished == b.finished && a.current?.set_uid == b.current?.set_uid
      && a.rest?.rest_id == b.rest?.rest_id && a.last_done?.log_id == b.last_done?.log_id
  }

  /// No workout is running: nothing to draw, nothing to remember.
  public func end() async {
    load()
    snapshot = nil
    log = []
    rewriteLog()
    saveSnapshot()
    await draw()
  }
}
