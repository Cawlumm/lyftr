import ActivityKit
import SwiftUI
import WidgetKit

struct RestCountdown: View {
  let endsAt: Date

  var body: some View {
    // The text counts by itself; nothing in the app has to run for it.
    Text(timerInterval: Date.now...max(endsAt, Date.now), countsDown: true)
      .monospacedDigit()
      .multilineTextAlignment(.trailing)
  }
}

struct WorkoutLockScreenView: View {
  let state: WorkoutActivityAttributes.ContentState

  var body: some View {
    HStack(alignment: .center, spacing: 12) {
      VStack(alignment: .leading, spacing: 2) {
        Text(state.title).font(.headline).lineLimit(1).truncationMode(.tail)
        Text(state.position).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        Text(state.detail).font(.subheadline).lineLimit(1)
      }
      Spacer(minLength: 8)
      if let endsAt = state.restEndsAt {
        RestCountdown(endsAt: endsAt)
          .font(.system(size: 34, weight: .semibold, design: .rounded))
          .frame(maxWidth: 110)
      }
    }
    .padding(16)
  }
}

struct WorkoutLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      WorkoutLockScreenView(state: context.state)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VStack(alignment: .leading, spacing: 2) {
            Text(context.state.title).font(.headline).lineLimit(1)
            Text(context.state.position).font(.caption).foregroundStyle(.secondary).lineLimit(1)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if let endsAt = context.state.restEndsAt {
            RestCountdown(endsAt: endsAt).font(.title2).frame(maxWidth: 80)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(context.state.detail).font(.subheadline).lineLimit(1)
        }
      } compactLeading: {
        Image(systemName: "dumbbell.fill")
      } compactTrailing: {
        if let endsAt = context.state.restEndsAt {
          RestCountdown(endsAt: endsAt).frame(maxWidth: 48)
        } else {
          Text(context.state.position).lineLimit(1)
        }
      } minimal: {
        Image(systemName: "dumbbell.fill")
      }
    }
  }
}
