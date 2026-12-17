import SwiftUI

// The widget's faces. Plain SwiftUI: every word comes from _shared/WidgetDisplay
// (tested there), and these only lay it out. One view per size:
//   SmallClassView      Home Screen, small
//   MediumClassView     Home Screen, medium: adds the rest of the day
//   LockRectangleView   Lock Screen, rectangular
//   LockInlineView      Lock Screen, the line beside the date
// NextClassWidget.swift picks between them.

private let codeFont = Font.system(size: 24, weight: .semibold, design: .serif)

/// "NEXT CLASS", "NOW", "TOMORROW": small tracked capitals, as in the app.
/// (Shared with RegistrationViews, as is MessageView below.)
struct Eyebrow: View {
  let text: String
  let color: Color
  var body: some View {
    Text(text)
      .font(.system(size: 11, weight: .semibold))
      .tracking(1.2)
      .foregroundStyle(color)
      .lineLimit(1)
      .minimumScaleFactor(0.8)
  }
}

/// The class itself: code, time, place, behind a bar in the course's colour
/// (the same colour the class has on the Schedule grid).
private struct ClassBlock: View {
  let display: ClassDisplay
  let palette: Palette
  /// How many lines the place may take. The small widget gives one of them
  /// up when there is a "Next: ..." line to fit underneath.
  var placeLines = 2

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      RoundedRectangle(cornerRadius: 1.5)
        .fill(Color(hex: display.colorHex) ?? palette.brand)
        .frame(width: 3)
      VStack(alignment: .leading, spacing: 2) {
        Text(display.code)
          .font(codeFont)
          .foregroundStyle(palette.ink)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        Text(display.headlineTime)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(palette.ink)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        if !display.place.isEmpty {
          Text(display.place)
            .font(.system(size: 12))
            .foregroundStyle(palette.stone)
            .lineLimit(placeLines)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}

/// The line under the class: when to leave home for the day's first class;
/// otherwise how far the next class is from the last one (a warning when the
/// gap is shorter than the trip), and under a class in progress what's next.
private struct BottomLine: View {
  let display: ClassDisplay
  let palette: Palette
  /// The medium widget lists what is next beside this, so it skips the
  /// "Next: ..." line here.
  var showFootnote = true

  var body: some View {
    if let leave = display.leaveLine {
      Label(leave, systemImage: "figure.walk")
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(palette.brand)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    } else {
      VStack(alignment: .leading, spacing: 2) {
        if showFootnote, let footnote = display.footnote {
          // With a walk line to fit underneath there is one line for this,
          // so it drops its "Next:" label; otherwise it may take two.
          Text(display.walkLine == nil ? footnote : (display.nextShort ?? footnote))
            .font(.system(size: 12))
            .foregroundStyle(palette.stone)
            .lineLimit(display.walkLine == nil ? 2 : 1)
            .minimumScaleFactor(0.8)
            .fixedSize(horizontal: false, vertical: true)
        }
        if let walk = display.walkLine {
          Label(walk, systemImage: display.walkSymbol)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(display.walkWarning ? palette.warning : palette.stone)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
        }
      }
    }
  }
}

struct MessageView: View {
  let title: String
  let detail: String
  let palette: Palette

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(title)
        .font(.system(size: 18, weight: .semibold, design: .serif))
        .foregroundStyle(palette.brand)
        .lineLimit(2)
        .minimumScaleFactor(0.8)
      Text(detail)
        .font(.system(size: 13))
        .foregroundStyle(palette.stone)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct SmallClassView: View {
  let display: WidgetDisplay
  let palette: Palette

  var body: some View {
    switch display {
    case .message(let title, let detail):
      MessageView(title: title, detail: detail, palette: palette)
    case .classInfo(let d):
      VStack(alignment: .leading, spacing: 6) {
        Eyebrow(text: d.eyebrow, color: palette.brand)
        ClassBlock(display: d, palette: palette, placeLines: d.footnote == nil ? 2 : 1)
        Spacer(minLength: 0)
        BottomLine(display: d, palette: palette)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }
}

struct MediumClassView: View {
  let display: WidgetDisplay
  let palette: Palette

  var body: some View {
    switch display {
    case .message(let title, let detail):
      MessageView(title: title, detail: detail, palette: palette)
    case .classInfo(let d):
      HStack(alignment: .top, spacing: 14) {
        VStack(alignment: .leading, spacing: 6) {
          Eyebrow(text: d.eyebrow, color: palette.brand)
          ClassBlock(display: d, palette: palette)
          Spacer(minLength: 0)
          if d.leaveLine != nil || d.walkLine != nil {
            BottomLine(display: d, palette: palette, showFootnote: false)
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

        Rectangle().fill(palette.hairline).frame(width: 1)

        VStack(alignment: .leading, spacing: 6) {
          if d.rows.isEmpty {
            // Nothing else today: use the room for the course's name.
            Eyebrow(text: "COURSE", color: palette.stone)
            Text(d.title.isEmpty ? d.code : d.title)
              .font(.system(size: 15, weight: .medium, design: .serif))
              .foregroundStyle(palette.ink)
              .lineLimit(2)
            Text(d.range)
              .font(.system(size: 12))
              .foregroundStyle(palette.stone)
            Spacer(minLength: 0)
            if let footnote = d.footnote {
              Text(footnote).font(.system(size: 12)).foregroundStyle(palette.stone).lineLimit(2)
            }
          } else {
            Eyebrow(text: "LATER", color: palette.stone)
            ForEach(Array(d.rows.prefix(3).enumerated()), id: \.offset) { _, row in
              HStack(alignment: .firstTextBaseline, spacing: 6) {
                Circle().fill(Color(hex: row.colorHex) ?? palette.brand).frame(width: 6, height: 6)
                VStack(alignment: .leading, spacing: 0) {
                  Text("\(row.time)  \(row.code)")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(palette.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                  if !row.place.isEmpty {
                    Text(row.place).font(.system(size: 11)).foregroundStyle(palette.stone).lineLimit(1)
                  }
                }
              }
            }
            if d.rows.count > 3 {
              Text("+\(d.rows.count - 3) more").font(.system(size: 11)).foregroundStyle(palette.stone)
            }
            Spacer(minLength: 0)
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }
}

/// Lock Screen, rectangular. The system draws it in one tint, so there are
/// no colours here: weight carries the order.
struct LockRectangleView: View {
  let display: WidgetDisplay

  var body: some View {
    switch display {
    case .message(let title, let detail):
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.headline).lineLimit(1)
        Text(detail).font(.caption).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .classInfo(let d):
      VStack(alignment: .leading, spacing: 1) {
        Text(d.eyebrow == "NOW" ? "Now: \(d.code)" : d.code)
          .font(.headline)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Text(d.when).font(.subheadline).lineLimit(1).minimumScaleFactor(0.8)
        // A transfer that won't fit outranks the room: it changes what to do.
        Text(d.leaveLine ?? (d.walkWarning ? d.walkLine : nil) ?? (d.place.isEmpty ? d.title : d.place))
          .font(.caption)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Lock Screen, the single line beside the date.
struct LockInlineView: View {
  let display: WidgetDisplay

  var body: some View {
    switch display {
    case .message(let title, _):
      Text(title)
    case .classInfo(let d):
      Text(d.inline)
    }
  }
}
