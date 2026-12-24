import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The pictures of the running workout: lock screen, and the three shapes of the Dynamic Island.
// Every word comes in through the state, already in the person's language and notation
// (snapshotFormat in @lyftr/shared): nothing here formats a number or knows a unit.

private let accent = Color("accent")

private extension WorkoutActivityAttributes.ContentState {
  /// The rest is counting: it has an end that has not come.
  func resting(stale: Bool) -> Date? {
    guard let ends = restEndsAt, !stale, ends > Date.now else { return nil }
    return ends
  }

  /// The rest has run out and nothing has been drawn since.
  func restOver(stale: Bool) -> Bool {
    guard let ends = restEndsAt else { return false }
    return stale || ends <= Date.now
  }

  var pausedClock: String? {
    guard let s = restPausedSeconds else { return nil }
    return "\(s / 60):" + String(format: "%02d", s % 60)
  }

  var idle: String { moreToDo ? openToContinueLabel : allDoneLabel }
}

private struct Countdown: View {
  let endsAt: Date

  var body: some View {
    // Counts by itself: nothing in the app has to run for it.
    Text(timerInterval: Date.now...max(endsAt, Date.now), countsDown: true)
      .monospacedDigit()
      .multilineTextAlignment(.trailing)
  }
}

private struct PressButton<I: AppIntent>: View {
  let label: String
  let symbol: String
  let prominent: Bool
  let intent: I

  var body: some View {
    Button(intent: intent) {
      Label(label, systemImage: symbol)
        .font(.subheadline.weight(.semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity, minHeight: 44)
    }
    .buttonStyle(.borderedProminent)
    .buttonBorderShape(.capsule)
    .tint(prominent ? accent : Color.secondary.opacity(0.35))
    .foregroundStyle(prominent ? Color.black : Color.primary)
  }
}

// Takes the latest tick back: small, beside the others, named for VoiceOver by the catalogue's word.
private struct UndoButton: View {
  let state: WorkoutActivityAttributes.ContentState
  let sessionId: String

  var body: some View {
    Button(intent: WorkoutUndoIntent(sessionId: sessionId, renderSeq: state.seq)) {
      Image(systemName: "arrow.uturn.backward")
        .font(.subheadline.weight(.semibold))
        .frame(minWidth: 44, minHeight: 44)
    }
    .buttonStyle(.borderedProminent)
    .buttonBorderShape(.capsule)
    .tint(Color.secondary.opacity(0.35))
    .foregroundStyle(Color.primary)
    .accessibilityLabel(state.undoLabel)
  }
}

// The row of buttons: more rest and skip while the rest counts, done for the set in front otherwise.
// "Done" is only there when a tick without looking would be a set the workout keeps.
private struct Buttons: View {
  let state: WorkoutActivityAttributes.ContentState
  let sessionId: String
  let stale: Bool

  var body: some View {
    if state.resting(stale: stale) != nil {
      HStack(spacing: 8) {
        if state.canUndo { UndoButton(state: state, sessionId: sessionId) }
        PressButton(label: state.addRestLabel, symbol: "plus", prominent: false, intent: WorkoutAddRestIntent(sessionId: sessionId, renderSeq: state.seq))
        PressButton(label: state.skipRestLabel, symbol: "forward.end.fill", prominent: true, intent: WorkoutSkipRestIntent(sessionId: sessionId, renderSeq: state.seq))
      }
    } else if state.hasCurrent && state.canLog && state.restPausedSeconds == nil {
      HStack(spacing: 8) {
        if state.canUndo { UndoButton(state: state, sessionId: sessionId) }
        PressButton(label: state.doneLabel, symbol: "checkmark", prominent: true, intent: WorkoutSetDoneIntent(sessionId: sessionId, renderSeq: state.seq))
      }
    } else if state.canUndo && state.restPausedSeconds == nil {
      UndoButton(state: state, sessionId: sessionId)
    }
  }
}

private struct SetLines: View {
  let state: WorkoutActivityAttributes.ContentState
  let caption: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let caption {
        Text(caption.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).lineLimit(1)
      }
      Text(state.hasCurrent ? state.title : state.idle)
        .font(.headline).lineLimit(1).truncationMode(.tail)
      if state.hasCurrent {
        Text("\(state.position) · \(state.detail)")
          .font(.subheadline).foregroundStyle(.secondary).lineLimit(1).truncationMode(.tail)
      }
    }
  }
}

private struct RestClock: View {
  let state: WorkoutActivityAttributes.ContentState
  let stale: Bool
  let size: CGFloat

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      if let ends = state.resting(stale: stale) {
        Text(state.restLabel.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).lineLimit(1)
        Countdown(endsAt: ends).font(.system(size: size, weight: .semibold, design: .rounded)).foregroundStyle(accent)
      } else if let clock = state.pausedClock {
        Text(state.pausedLabel.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).lineLimit(1)
        Text(clock).font(.system(size: size, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(.secondary)
      } else if state.restOver(stale: stale) {
        Text(state.restOverLabel).font(.subheadline.weight(.semibold)).foregroundStyle(accent).lineLimit(1)
      }
    }
  }
}

private struct LockScreenView: View {
  let state: WorkoutActivityAttributes.ContentState
  let sessionId: String
  let stale: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .center, spacing: 12) {
        SetLines(state: state, caption: state.resting(stale: stale) != nil && state.hasCurrent ? state.nextLabel : nil)
        Spacer(minLength: 8)
        RestClock(state: state, stale: stale, size: 34).frame(maxWidth: 120, alignment: .trailing)
      }
      Buttons(state: state, sessionId: sessionId, stale: stale)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
  }
}

struct WorkoutLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      LockScreenView(state: context.state, sessionId: context.attributes.sessionId, stale: context.isStale)
        .widgetURL(URL(string: "lyftr://workouts/active"))
    } dynamicIsland: { context in
      let state = context.state
      let stale = context.isStale
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          SetLines(state: state, caption: state.resting(stale: stale) != nil && state.hasCurrent ? state.nextLabel : nil)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          RestClock(state: state, stale: stale, size: 26).frame(maxWidth: 90, alignment: .trailing).padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          Buttons(state: state, sessionId: context.attributes.sessionId, stale: stale).padding(.top, 4)
        }
      } compactLeading: {
        Image(systemName: "dumbbell.fill").foregroundStyle(accent)
      } compactTrailing: {
        if let ends = state.resting(stale: stale) {
          Countdown(endsAt: ends).foregroundStyle(accent).frame(maxWidth: 44)
        } else if let clock = state.pausedClock {
          Text(clock).monospacedDigit().foregroundStyle(.secondary)
        } else {
          Text(state.hasCurrent ? state.positionShort : "✓").monospacedDigit().lineLimit(1)
        }
      } minimal: {
        if let ends = state.resting(stale: stale) {
          Countdown(endsAt: ends).foregroundStyle(accent).font(.caption2).frame(maxWidth: 36)
        } else {
          Image(systemName: "dumbbell.fill").foregroundStyle(accent)
        }
      }
      .widgetURL(URL(string: "lyftr://workouts/active"))
      .keylineTint(accent)
    }
  }
}
