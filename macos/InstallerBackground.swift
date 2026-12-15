import AppKit

// Finder positions the app and Applications shortcut at (150, 155) and (490, 155)
// from the top left. Keep the icon and label areas clear at both backing scales.
let size = NSSize(width: 640, height: 324)
let output = URL(fileURLWithPath: CommandLine.arguments[1])
let ink = NSColor(srgbRed: 0.14, green: 0.11, blue: 0.18, alpha: 1)
let pink = NSColor(srgbRed: 0.82, green: 0.19, blue: 0.44, alpha: 1)

func center(_ title: String, at y: CGFloat, font: NSFont, color: NSColor) {
    let label = NSAttributedString(string: title, attributes: [.font: font, .foregroundColor: color])
    let bounds = label.size()
    label.draw(at: NSPoint(x: (size.width - bounds.width) / 2, y: y - bounds.height / 2))
}

for scale in [1, 2] {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: Int(size.width) * scale, pixelsHigh: Int(size.height) * scale,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
        bytesPerRow: 0, bitsPerPixel: 0)!
    bitmap.size = size
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
    let tint = NSColor(srgbRed: 1, green: 0.93, blue: 0.96, alpha: 1)
    NSGradient(starting: .white, ending: tint)!.draw(in: NSRect(origin: .zero, size: size), angle: 90)
    center("Drag Tap4K to Applications", at: 270, font: .systemFont(ofSize: 25, weight: .bold), color: ink)
    center(
        "Then open Tap4K from Applications.", at: 43,
        font: .systemFont(ofSize: 15, weight: .medium), color: ink.withAlphaComponent(0.78))

    // An arrow in the middle of the two Finder icons.
    let arrow = NSBezierPath()
    arrow.move(to: NSPoint(x: 275, y: 169))
    arrow.line(to: NSPoint(x: 365, y: 169))
    arrow.move(to: NSPoint(x: 347, y: 187))
    arrow.line(to: NSPoint(x: 365, y: 169))
    arrow.line(to: NSPoint(x: 347, y: 151))
    arrow.lineWidth = 6
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    pink.setStroke()
    arrow.stroke()

    // Mirror the accent bars at the edges of the window.
    for (index, height) in [14, 35, 19, 9, 23, 17, 8].enumerated() {
        pink.withAlphaComponent(0.48 - CGFloat(index) * 0.05).setFill()
        for x in [index * 10 + 12, 624 - index * 10] {
            let bar = NSRect(x: x, y: 169 - height / 2, width: 4, height: height)
            NSBezierPath(roundedRect: bar, xRadius: 2, yRadius: 2).fill()
        }
    }
    let name = scale == 1 ? "install.png" : "install@2x.png"
    try bitmap.representation(using: .png, properties: [:])!.write(to: output.appendingPathComponent(name))
}
