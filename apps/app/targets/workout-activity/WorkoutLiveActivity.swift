import ActivityKit
import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// The pictures of the running workout: lock screen, and the three shapes of the Dynamic Island.
// Design "plates on the bar" (docs/guides/live-activity.md): the exercise's bar with a plate for
// each finished set, one large number beside it (the weight while lifting, the countdown while
// resting), the buttons under it.
//
// Every word comes in through the state, already in the person's language and notation
// (snapshotFormat in @lyftr/shared): nothing here formats a number or knows a unit. What a card
// shows is decided once, in `Card`; the views below only place it. Sizes are in `Size`, colours
// in `Ink`, fonts in `Lettering`.

// MARK: - What the card shows

private typealias CardState = WorkoutActivityAttributes.ContentState

private enum Phase {
  case lifting, resting, paused, restOver, leftOpen, allDone, openApp
}

private struct Card {
  let state: CardState
  let stale: Bool

  /// The rest is counting: it has an end that has not come.
  var restEnds: Date? {
    guard let ends = state.restEndsAt, !stale, ends > Date.now else { return nil }
    return ends
  }

  var phase: Phase {
    if !state.hasCurrent { return state.moreToDo ? .openApp : .allDone }
    if restEnds != nil { return .resting }
    if state.restPausedSeconds != nil { return .paused }
    if state.restEndsAt != nil { return .restOver }
    if stale, state.staleLabel != nil { return .leftOpen }
    return .lifting
  }

  var title: String {
    switch phase {
    case .allDone: return state.allDoneLabel
    case .openApp: return state.openToContinueLabel
    default: return state.title
    }
  }

  /// The line under the name.
  var under: String {
    switch phase {
    case .resting, .paused: return restLine
    case .restOver: return state.restOverLabel
    case .leftOpen: return leftOpenLine
    case .allDone: return state.finishLabel ?? ""
    case .openApp: return ""
    case .lifting: return state.face?.under ?? "\(state.position) · \(state.detail)"
    }
  }

  /// The line beside the bar.
  var side: String {
    switch phase {
    case .resting, .paused: return state.face?.next ?? "\(state.nextLabel): \(state.detail)"
    case .restOver, .leftOpen: return state.face?.under ?? state.position
    case .lifting: return state.face?.side ?? ""
    case .allDone, .openApp: return ""
    }
  }

  /// "Rest until 2:24": when the rest ends, not how much is left, so the line is as true a minute
  /// after the end as before it.
  var restLine: String {
    let word = phase == .paused ? state.pausedLabel : state.restLabel
    guard phase == .resting, let ends = state.restEndsAt, let template = state.restUntilLabel else { return word }
    return template.replacingOccurrences(of: "{t}", with: Card.time(ends))
  }

  /// "No set since 14:05".
  var leftOpenLine: String {
    guard let label = state.staleLabel else { return "" }
    guard let since = state.staleSince else { return label }
    return label.replacingOccurrences(of: "{t}", with: Card.time(since))
  }

  /// A time of day, the one thing put into words here: only the phone knows whether its owner
  /// reads 14:05 or 2:05 PM.
  static func time(_ date: Date) -> String { date.formatted(date: .omitted, time: .shortened) }

  static func clock(_ seconds: Int) -> String {
    let h = seconds / 3600, m = (seconds % 3600) / 60, s = seconds % 60
    return h > 0 ? "\(h):" + String(format: "%02d:%02d", m, s) : "\(m):" + String(format: "%02d", s)
  }

  var overAnHour: Bool {
    guard let ends = restEnds else { return false }
    return ends.timeIntervalSinceNow >= 3600
  }

  /// Under ten minutes the clock has four figures, not five.
  var underTenMinutes: Bool {
    guard let ends = restEnds else { return false }
    return ends.timeIntervalSinceNow < 600
  }

  /// The running rest from its start to its end, for the bar that drains; nil when the two are
  /// not in that order.
  var restSpan: ClosedRange<Date>? {
    guard state.noRestLine != true, let ends = restEnds, let starts = state.restStartsAt, starts < ends else { return nil }
    return starts...ends
  }

  var doneLabel: String { state.face?.done ?? state.doneLabel }
  /// The bar's sets. With every set done there is no set in front to carry them: one plate a set done.
  var marks: String {
    if let marks = state.face?.marks, state.hasCurrent { return marks }
    guard phase == .allDone, let done = state.setsDone, let count = Int(done) else { return "" }
    return String(repeating: "b", count: min(max(count, 0), 16))
  }
  var picture: String { state.hasCurrent ? (state.face?.picture ?? "") : "" }
  /// The exercise's own figure, by name; empty for none.
  var figure: String { state.hasCurrent ? (state.figure ?? "") : "" }
  var figureMoves: Bool { state.movingFigure == true }
  var showsDone: Bool { state.hasCurrent && state.canLog && restEnds == nil && state.restPausedSeconds == nil }

  /// The whole card in one sentence, for VoiceOver.
  var speech: String {
    switch phase {
    case .resting, .paused: return "\(state.title). \(restLine). \(side)"
    case .restOver: return "\(state.restOverLabel). \(state.face?.speech ?? state.title)"
    case .leftOpen: return "\(state.face?.speech ?? state.title) \(leftOpenLine)"
    case .lifting: return state.face?.speech ?? "\(state.title), \(state.position), \(state.detail)"
    case .allDone: return "\(state.allDoneLabel). \(state.finishLabel ?? "")"
    case .openApp: return state.openToContinueLabel
    }
  }
}

// MARK: - Sizes, colours, fonts: each in one place

private enum Size {
  static let weight: CGFloat = 56
  static let countdown: CGFloat = 60
  static let countdownHours: CGFloat = 44
  static let countdownWidth: CGFloat = 142
  /// "9:59" and under: four figures. A press on "more rest" redraws the card, so 9:55 + 15 s gets the wide frame.
  static let countdownNarrowWidth: CGFloat = 112
  static let countdownHoursWidth: CGFloat = 178
  static let picture: CGFloat = 44
  static let topRow: CGFloat = 56
  static let barRow: CGFloat = 22
  static let button: CGFloat = 44
  static let buttonLarge: CGFloat = 52
  static let name: CGFloat = 17
  static let nameSmall: CGFloat = 15
  static let line: CGFloat = 13
  // The expanded island is 160 pt at most, and the camera's row takes the top of it: beside
  // 44 pt buttons there are 40 pt left for the name and the number.
  static let islandRow: CGFloat = 40
  static let islandGap: CGFloat = 4
  static let islandNumber: CGFloat = 38
  static let islandHours: CGFloat = 30
  static let islandCountdownWidth: CGFloat = 94
  static let islandHoursWidth: CGFloat = 124
  static let islandPicture: CGFloat = 34
}

/// The dark colours of packages/shared/src/theme (tokens.ts, ROLES, STEEL), written once for
/// Swift. The card is dark in either appearance, as the island is: the lock screen has been seen
/// to hand the card one appearance and draw its ground in the other.
private struct Ink {
  let primary = Color(hex: 0xF1F5F9)
  let quiet = Color(hex: 0xA6B4C9)
  let countdown = Color(hex: 0x38D8FB)
  let background = Color(hex: 0x0D1629)
  let mainFill = Color(hex: 0x38D8FB)
  let mainInk = Color(hex: 0x0F172A)
  let quietFill = Color(red: 148 / 255, green: 190 / 255, blue: 235 / 255).opacity(0.18)
  let steel = Color(hex: 0x8AA6D6)
  func plate(_ mark: Character) -> Color {
    switch mark {
    case "u": return Color(hex: 0x3B82F6)
    case "p": return Color(hex: 0xBFD6E8)
    default: return Color(hex: 0x22D3EE)
    }
  }
}

private extension Color {
  init(hex: UInt32) {
    self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
  }
}

/// The app's own two families, bundled with the extension; the rounded system face if a file did
/// not register. Sizes are fixed: the card may not grow past the height the system allows.
private enum Lettering {
  static func named(_ name: String, _ size: CGFloat, fallback: Font.Weight) -> Font {
    UIFont(name: name, size: size) != nil ? Font.custom(name, fixedSize: size) : Font.system(size: size, weight: fallback, design: .rounded)
  }
  static func number(_ size: CGFloat) -> Font { named("Outfit-ExtraBold", size, fallback: .heavy) }
  static func strong(_ size: CGFloat) -> Font { named("Outfit-Bold", size, fallback: .bold) }
  static func name(_ size: CGFloat) -> Font { named("Outfit-SemiBold", size, fallback: .semibold) }
  static func text(_ size: CGFloat) -> Font { named("PlusJakartaSans-SemiBold", size, fallback: .semibold) }
  static func textBold(_ size: CGFloat) -> Font { named("PlusJakartaSans-Bold", size, fallback: .bold) }
}

// MARK: - Pieces

/// A drawing that ships with the extension, by name; nothing when there is none.
private struct Art: View {
  let name: String
  let width: CGFloat
  let height: CGFloat

  var body: some View {
    if let image = UIImage(named: name) {
      Image(uiImage: image).resizable().scaledToFit().frame(width: width, height: height).accessibilityHidden(true)
    }
  }
}

/// The figures the extension holds, by the name the snapshot gives: `figure-<name>` and, for the
/// moving demo, its second pose `figure2-<name>`. WebP or PNG, loose in the bundle.
private enum Figures {
  static func image(_ name: String, pose: Int = 1) -> UIImage? {
    // A name is small letters, digits and hyphens; anything else is not looked for.
    guard !name.isEmpty, name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }) else { return nil }
    let file = (pose == 1 ? "figure-" : "figure\(pose)-") + name
    for kind in ["webp", "png"] {
      if let path = Bundle.main.path(forResource: file, ofType: kind), let image = UIImage(contentsOfFile: path) { return image }
    }
    return nil
  }
}

/// What stands for the exercise: its own figure where the extension holds one, else the drawing
/// of its gear, else nothing.
private struct Picture: View {
  let card: Card
  let side: CGFloat

  var body: some View {
    if let figure = Figures.image(card.figure) {
      if card.figureMoves, let second = Figures.image(card.figure, pose: 2) {
        MovingFigure(first: figure, second: second, side: side)
      } else {
        Image(uiImage: figure).resizable().scaledToFit().frame(width: side, height: side).accessibilityHidden(true)
      }
    } else if !card.picture.isEmpty {
      Art(name: "gear-\(card.picture)", width: side, height: side)
    }
  }
}

/// A demo, behind a build switch: the figure goes from one pose to the other every second. A Live
/// Activity cannot animate by itself; the one thing the system redraws unasked is a timer text.
/// So each pose is masked by a clock in a font of our own whose digits are a full block or
/// nothing (scripts/make-beat-fonts.py): in one font the even seconds are the block, in the other
/// the odd ones. With less motion asked for, or the screen dimmed, the first pose stands still.
private struct MovingFigure: View {
  let first: UIImage
  let second: UIImage
  let side: CGFloat
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.isLuminanceReduced) private var dimmed

  var body: some View {
    if reduceMotion || dimmed {
      pose(first)
    } else {
      ZStack {
        pose(first).mask { Beat(font: "LyftrBeatA", side: side) }
        pose(second).mask { Beat(font: "LyftrBeatB", side: side) }
      }
    }
  }

  private func pose(_ image: UIImage) -> some View {
    Image(uiImage: image).resizable().scaledToFit().frame(width: side, height: side).accessibilityHidden(true)
  }
}

/// A square that is there one second and gone the next: the last digit of a running clock.
private struct Beat: View {
  let font: String
  let side: CGFloat

  var body: some View {
    // Since midnight, so the clock is never longer than "23:59:59": every character is one em
    // wide, the row has room for all of them, and only the last one is inside the square.
    Text(Calendar.current.startOfDay(for: .now), style: .timer)
      .font(.custom(font, fixedSize: side))
      .multilineTextAlignment(.trailing)
      .lineLimit(1)
      .frame(width: side * 9, height: side, alignment: .trailing)
      .frame(width: side, height: side, alignment: .trailing)
      .clipped()
      .accessibilityHidden(true)
  }
}

/// The running clock. It counts by itself, and its frame is fixed so the digits do not push the row.
private struct Countdown: View {
  let endsAt: Date
  let font: Font
  let width: CGFloat
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    // Counts down to the end and stands on 0:00 there. The open form (`style: .timer`) goes on
    // upwards after the end, and until the system redraws the card, about a minute later, "0:18"
    // in the rest's colour read as eighteen seconds left.
    Text(timerInterval: min(Date.now, endsAt)...endsAt, countsDown: true)
      .font(font)
      .monospacedDigit()
      .multilineTextAlignment(.trailing)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .frame(width: width, alignment: .trailing)
      .contentTransition(reduceMotion ? .identity : .numericText())
  }
}

/// The rest as a line that drains by itself: the system moves it, with no redraw, and at the end
/// of the rest it is empty.
private struct RestLine: View {
  let span: ClosedRange<Date>
  let ink: Ink

  var body: some View {
    ProgressView(timerInterval: span, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
      .progressViewStyle(.linear)
      .tint(ink.countdown)
      .frame(height: 4)
      .accessibilityHidden(true)
  }
}

/// The exercise's bar: a plate for each finished set, an oval for the set in front, a ring for each to come.
private struct Bar: View {
  let marks: String
  let ink: Ink
  let flat: Bool
  var scale: CGFloat = 1

  var body: some View {
    let list = Array(marks)
    // Many sets move together, as plates do on a real bar.
    let step: CGFloat = (list.count > 9 ? 9 : 19.2) * scale
    // No sets to show (all done, or the app must be opened): no bar either.
    if !list.isEmpty {
    ZStack(alignment: .leading) {
      Capsule().fill(ink.steel).frame(width: CGFloat(max(list.count, 1)) * step + 16 * scale, height: 3 * scale)
      RoundedRectangle(cornerRadius: 1.5).fill(ink.steel).frame(width: 4 * scale, height: 12 * scale)
      HStack(spacing: 0) {
        ForEach(Array(list.enumerated()), id: \.offset) { item in
          place(item.element).frame(width: step, height: 22.4 * scale)
        }
      }
      .padding(.leading, 8 * scale)
    }
    .frame(height: Size.barRow * scale)
    .accessibilityHidden(true)
    }
  }

  @ViewBuilder private func place(_ mark: Character) -> some View {
    if mark == ">" {
      Capsule().stroke(ink.primary, lineWidth: 1.75).frame(width: 12 * scale, height: 21 * scale)
    } else if mark == "o" {
      Circle().stroke(ink.steel, lineWidth: 1.5).frame(width: 7 * scale, height: 7 * scale)
    } else if !flat, let image = UIImage(named: mark == "u" ? "plate-blue" : mark == "p" ? "plate-pale" : "plate-bright") {
      Image(uiImage: image).resizable().scaledToFit().frame(width: 14 * scale, height: 22.4 * scale)
        .transition(.move(edge: .top).combined(with: .opacity))
    } else {
      RoundedRectangle(cornerRadius: 4).fill(flat ? ink.quiet : ink.plate(mark)).frame(width: 8 * scale, height: 21 * scale)
    }
  }
}

/// A button's face: filled (main), quietly filled, or an outline when the screen is dimmed.
private struct PressLabel: View {
  let label: String
  let symbol: String?
  let main: Bool
  let ink: Ink
  let dimmed: Bool
  let wordsOnly: Bool

  var body: some View {
    HStack(spacing: 6) {
      if let symbol, !wordsOnly { Image(systemName: symbol).font(.system(size: 15, weight: .bold)) }
      Text(label).font(Lettering.strong(16)).lineLimit(1).minimumScaleFactor(0.75)
    }
    .foregroundStyle(dimmed ? ink.quiet : main ? ink.mainInk : ink.primary)
    .frame(maxWidth: .infinity, minHeight: wordsOnly ? Size.buttonLarge : Size.button)
    .background {
      if dimmed {
        Capsule().stroke(ink.quiet, lineWidth: 1)
      } else {
        Capsule().fill(main ? ink.mainFill : ink.quietFill)
      }
    }
    .contentShape(Capsule())
  }
}

/// The row of buttons. Undo, more rest and skip while the rest counts; done for the set in front
/// otherwise, with undo beside it while there is a tick to take back. "Done" is only there when
/// a tick without looking would be a set the workout keeps.
///
/// When the rest is over the row keeps its three places: undo, more rest, and "done" where skip
/// stood. The system turns the card to "Rest over" by itself, about a minute after the end, and a
/// thumb on its way to "+15 s" must not find "Set n done" there and log a set nobody lifted.
/// "+15 s" means on this card what it means on the one before: a rest of that length from now.
private struct Buttons: View {
  let card: Card
  let sessionId: String
  let ink: Ink
  let dimmed: Bool
  let wordsOnly: Bool

  private func face(_ label: String, _ symbol: String?, main: Bool = false) -> PressLabel {
    PressLabel(label: label, symbol: symbol, main: main, ink: ink, dimmed: dimmed, wordsOnly: wordsOnly)
  }

  var body: some View {
    let state = card.state
    HStack(spacing: 8) {
      if card.restEnds != nil {
        if state.canUndo {
          Button(intent: WorkoutUndoIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.undoLabel, "arrow.uturn.backward") }
            .accessibilityIdentifier("la-undo")
        }
        Button(intent: WorkoutAddRestIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.addRestLabel, nil) }
          .accessibilityIdentifier("la-add")
        Button(intent: WorkoutSkipRestIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.skipRestLabel, "forward.end") }
          .accessibilityIdentifier("la-skip")
      } else if card.phase == .restOver {
        if state.canUndo {
          Button(intent: WorkoutUndoIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.undoLabel, "arrow.uturn.backward") }
            .accessibilityIdentifier("la-undo")
        }
        Button(intent: WorkoutAddRestIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.addRestLabel, nil) }
          .accessibilityIdentifier("la-add")
        // No tick mark beside the words: a third of the row is narrow for "Set 4 done". Without
        // the button (a set that cannot be ticked unseen) the other two keep their places.
        if card.showsDone {
          Button(intent: WorkoutSetDoneIntent(sessionId: sessionId, renderSeq: state.seq)) { face(card.doneLabel, nil, main: true) }
            .accessibilityIdentifier("la-done")
        } else {
          Color.clear.frame(maxWidth: .infinity, minHeight: 1)
        }
      } else {
        let beside = card.showsDone || !state.hasCurrent
        if state.canUndo, state.restPausedSeconds == nil {
          Button(intent: WorkoutUndoIntent(sessionId: sessionId, renderSeq: state.seq)) { face(state.undoLabel, "arrow.uturn.backward") }
            .accessibilityIdentifier("la-undo")
            .frame(maxWidth: beside ? 104 : .infinity)
        }
        if card.showsDone {
          // A card left open keeps its button, quietly: it is not a claim about now.
          Button(intent: WorkoutSetDoneIntent(sessionId: sessionId, renderSeq: state.seq)) {
            face(card.doneLabel, "checkmark", main: card.phase != .leftOpen)
          }
          .accessibilityIdentifier("la-done")
        } else if !state.hasCurrent, let open = state.openAppLabel, let url = URL(string: "lyftr://workouts/active") {
          Link(destination: url) { face(open, "arrow.up.right", main: true) }
        }
      }
    }
    .buttonStyle(.plain)
  }
}

/// The large thing on the right: the countdown while resting, else the weight (or reps, or the time to hold).
private struct BigNumber: View {
  let card: Card
  let ink: Ink
  let dimmed: Bool
  var tight = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let state = card.state
    let number = tight ? Size.islandNumber : Size.weight
    let clock = tight ? Size.islandNumber : Size.countdown
    if let ends = card.restEnds {
      Countdown(
        endsAt: ends,
        font: Lettering.number(card.overAnHour ? (tight ? Size.islandHours : Size.countdownHours) : clock),
        width: card.overAnHour
          ? (tight ? Size.islandHoursWidth : Size.countdownHoursWidth)
          : (tight ? Size.islandCountdownWidth : card.underTenMinutes ? Size.countdownNarrowWidth : Size.countdownWidth))
        .foregroundStyle(dimmed ? ink.primary : ink.countdown)
    } else if let seconds = state.restPausedSeconds {
      Text(Card.clock(seconds)).font(Lettering.number(clock)).monospacedDigit().foregroundStyle(ink.quiet).lineLimit(1)
    } else if !state.hasCurrent {
      if let count = state.setsDone, card.phase == .allDone {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(count).font(Lettering.number(number)).monospacedDigit().foregroundStyle(ink.primary)
          Text(state.setsUnit ?? "").font(Lettering.textBold(15)).foregroundStyle(ink.quiet)
        }
      }
    } else if let face = state.face {
      let tone = card.phase == .leftOpen ? ink.quiet : ink.primary
      HStack(alignment: .lastTextBaseline, spacing: 4) {
        Text(face.big).font(Lettering.number(number)).monospacedDigit().foregroundStyle(tone)
          .lineLimit(1).minimumScaleFactor(0.6)
          .contentTransition(reduceMotion ? .identity : .numericText())
        if face.small.isEmpty {
          Text(face.unit).font(Lettering.textBold(15)).foregroundStyle(ink.quiet).lineLimit(1)
        } else {
          VStack(alignment: .leading, spacing: 0) {
            Text(face.unit).font(Lettering.textBold(14)).foregroundStyle(ink.quiet).lineLimit(1)
            Text(face.small).font(Lettering.strong(tight ? 19 : 26)).monospacedDigit().foregroundStyle(tone).lineLimit(1)
          }
        }
      }
      .layoutPriority(1)
    } else {
      Text(state.detail).font(Lettering.strong(22)).foregroundStyle(ink.primary).lineLimit(1)
    }
  }
}

/// Name and one line under it, with the drawing before them where one exists.
private struct Words: View {
  let card: Card
  let ink: Ink
  let line: String
  let picture: Bool
  let large: Bool
  var tight = false

  var body: some View {
    let side = tight ? Size.islandPicture : Size.picture
    HStack(alignment: .center, spacing: 8) {
      if picture { Picture(card: card, side: side) }
      VStack(alignment: .leading, spacing: 1) {
        // One line at the full size where it fits, else two smaller ones.
        ViewThatFits(in: .horizontal) {
          Text(card.title).font(Lettering.name(large ? 21 : Size.name)).lineLimit(1)
          // In the island there is one line's room: the smaller size, and cut at the end if it must be.
          Text(card.title).font(Lettering.name(large ? 18 : Size.nameSmall)).lineLimit(tight ? 1 : 2)
        }
        .foregroundStyle(card.phase == .leftOpen ? ink.quiet : ink.primary)
        if !line.isEmpty {
          if card.phase == .restOver {
            // Words and a bell: the end of the rest is never told by colour alone.
            Label(line, systemImage: "bell.fill")
              .font(Lettering.textBold(12)).foregroundStyle(ink.background)
              .padding(.horizontal, 8).padding(.vertical, 2)
              .background(Capsule().fill(ink.primary))
          } else {
            Text(line).font(Lettering.text(large ? 17 : Size.line))
              .foregroundStyle(card.phase == .leftOpen ? ink.primary : ink.quiet).lineLimit(1).minimumScaleFactor(0.8)
          }
        }
      }
    }
  }
}

// MARK: - Lock screen

private struct LockScreenView: View {
  let state: CardState
  let sessionId: String
  let stale: Bool
  @Environment(\.isLuminanceReduced) private var dimmed
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.widgetRenderingMode) private var rendering

  var body: some View {
    let card = Card(state: state, stale: stale)
    let ink = Ink()
    let large = typeSize >= .accessibility1
    let plain = dimmed || rendering != .fullColor
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .center, spacing: 8) {
        // At the largest sizes there is no bar row, so what comes next stands under the name.
        Words(card: card, ink: ink, line: large && card.restEnds != nil ? card.side : card.under, picture: !plain && !large, large: large)
        Spacer(minLength: 4)
        // At the largest sizes the line under the name says what comes next, so the word for
        // what the number is stands before it.
        if large, card.restEnds != nil {
          Text(state.restLabel).font(Lettering.text(15)).foregroundStyle(ink.quiet).lineLimit(1)
        }
        BigNumber(card: card, ink: ink, dimmed: dimmed)
      }
      .frame(height: Size.topRow)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(card.speech)
      // In the gap under the clock, as wide as it: no height of its own.
      .overlay(alignment: .bottomTrailing) {
        if let span = card.restSpan, !large {
          RestLine(span: span, ink: ink)
            .frame(width: card.overAnHour ? Size.countdownHoursWidth : card.underTenMinutes ? Size.countdownNarrowWidth : Size.countdownWidth)
            .offset(y: 4)
        }
      }
      // The bar gives its room to the words there: its meaning is in "Set 3 of 4".
      if !large {
        HStack(alignment: .center, spacing: 8) {
          Bar(marks: card.marks, ink: ink, flat: plain, scale: 0.8)
          Spacer(minLength: 4)
          // While resting this is what the person does next: it reads before the small print.
          if card.restEnds != nil {
            Text(card.side).font(Lettering.strong(17)).foregroundStyle(ink.primary).lineLimit(1).minimumScaleFactor(0.7)
          } else {
            Text(card.side).font(Lettering.text(Size.line)).foregroundStyle(ink.quiet).lineLimit(1).minimumScaleFactor(0.75)
          }
        }
        .frame(height: Size.barRow)
        .padding(.top, 4)
        .accessibilityHidden(true)
      }
      Buttons(card: card, sessionId: sessionId, ink: ink, dimmed: dimmed, wordsOnly: large)
        .padding(.top, 6)
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    // The ground is drawn here, under the words, so the two cannot disagree; the tint asks the
    // system for the same colour around it. Dimmed or tinted, the system's own ground stays.
    .frame(maxWidth: .infinity)
    .background { if !plain { ink.background } }
    .activityBackgroundTint(plain ? nil : ink.background)
    .activitySystemActionForegroundColor(ink.primary)
  }
}

// MARK: - The compact island

private struct CompactLeading: View {
  let card: Card
  let ink: Ink

  var body: some View {
    HStack(spacing: 4) {
      // The plate, not the exercise's figure: at this size a figure is a blot of colour (a plank
      // is a streak), and the plate is ours.
      Art(name: "plate-disc", width: 17, height: 17)
      Text(card.state.hasCurrent ? card.state.positionShort : "✓")
        .font(Lettering.strong(14)).monospacedDigit().foregroundStyle(ink.primary).lineLimit(1).fixedSize()
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(card.speech)
  }
}

private struct CompactTrailing: View {
  let card: Card
  let ink: Ink

  var body: some View {
    if let ends = card.restEnds {
      Countdown(endsAt: ends, font: Lettering.strong(14), width: card.overAnHour ? 56 : 40).foregroundStyle(ink.countdown)
    } else if let seconds = card.state.restPausedSeconds {
      Text(Card.clock(seconds)).font(Lettering.strong(14)).monospacedDigit().foregroundStyle(ink.quiet)
    } else {
      // "100×5" where it fits, else the weight alone.
      ViewThatFits(in: .horizontal) {
        Text(card.state.face?.short ?? "").font(Lettering.strong(14)).monospacedDigit().lineLimit(1)
        Text(card.state.face?.big ?? "").font(Lettering.strong(14)).monospacedDigit().lineLimit(1)
      }
      .foregroundStyle(ink.primary)
      .frame(maxWidth: 66, alignment: .trailing)
    }
  }
}

// The island can be drawn narrower than usual: an iPhone on its side, or two activities at once
// (`isDynamicIslandLimitedInWidth`, iOS 27). Apple's advice for that: a leading side that stands
// for the whole activity and an empty trailing side. The value exists only in the iOS 27 SDK, so
// with an older Xcode the wide form is all there is.
#if compiler(>=6.4)
private struct WhenIslandIsNarrow<Narrow: View, Wide: View>: View {
  @ViewBuilder let narrow: () -> Narrow
  @ViewBuilder let wide: () -> Wide

  var body: some View {
    if #available(iOS 27.0, *) {
      NarrowIslandReader(narrow: narrow, wide: wide)
    } else {
      wide()
    }
  }
}

@available(iOS 27.0, *)
private struct NarrowIslandReader<Narrow: View, Wide: View>: View {
  @Environment(\.isDynamicIslandLimitedInWidth) private var limited
  let narrow: () -> Narrow
  let wide: () -> Wide

  var body: some View {
    if limited { narrow() } else { wide() }
  }
}
#else
private struct WhenIslandIsNarrow<Narrow: View, Wide: View>: View {
  @ViewBuilder let narrow: () -> Narrow
  @ViewBuilder let wide: () -> Wide

  var body: some View { wide() }
}
#endif

// MARK: - The widget

struct WorkoutLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      LockScreenView(state: context.state, sessionId: context.attributes.sessionId, stale: context.isStale)
        .widgetURL(URL(string: "lyftr://workouts/active"))
    } dynamicIsland: { context in
      let card = Card(state: context.state, stale: context.isStale)
      // The island is black whatever the appearance.
      let ink = Ink()
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Bar(marks: card.marks, ink: ink, flat: false, scale: 0.8).padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.trailing) {
          // The word alone, and the rest draining under it: the length has no room beside the camera.
          if card.restEnds != nil {
            VStack(alignment: .trailing, spacing: 3) {
              Text(context.state.restLabel).font(Lettering.name(15)).foregroundStyle(ink.quiet).lineLimit(1)
              if let span = card.restSpan { RestLine(span: span, ink: ink).frame(width: 44) }
            }
            .padding(.trailing, 6)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(spacing: Size.islandGap) {
            HStack(alignment: .center, spacing: 8) {
              // The bar is beside the camera here, so while resting the line says what comes next.
              Words(card: card, ink: ink, line: card.restEnds != nil ? card.side : card.under, picture: true, large: false, tight: true)
              Spacer(minLength: 4)
              BigNumber(card: card, ink: ink, dimmed: false, tight: true)
            }
            .frame(height: Size.islandRow)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(card.speech)
            Buttons(card: card, sessionId: context.attributes.sessionId, ink: ink, dimmed: false, wordsOnly: false)
          }
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        // Narrow, the leading side alone has to say it: the countdown while resting.
        WhenIslandIsNarrow {
          if let ends = card.restEnds {
            Countdown(endsAt: ends, font: Lettering.strong(14), width: card.overAnHour ? 56 : 40).foregroundStyle(ink.countdown)
          } else {
            CompactLeading(card: card, ink: ink)
          }
        } wide: {
          CompactLeading(card: card, ink: ink)
        }
      } compactTrailing: {
        // An empty trailing side is hidden by the system.
        WhenIslandIsNarrow {
          EmptyView()
        } wide: {
          CompactTrailing(card: card, ink: ink)
        }
      } minimal: {
        if let ends = card.restEnds {
          Countdown(endsAt: ends, font: Lettering.strong(12.5), width: 34).foregroundStyle(ink.countdown)
        } else {
          // The number of the set in front, in a ring: a shape of its own, not a colour.
          Text(context.state.positionShort.split(separator: "/").first.map(String.init) ?? "✓")
            .font(Lettering.strong(13)).monospacedDigit().foregroundStyle(ink.primary)
            .frame(width: 26, height: 26)
            .overlay(Circle().stroke(ink.countdown, lineWidth: 2.5))
            .accessibilityLabel(card.speech)
        }
      }
      .widgetURL(URL(string: "lyftr://workouts/active"))
      .keylineTint(ink.countdown.opacity(0.4))
    }
  }
}
