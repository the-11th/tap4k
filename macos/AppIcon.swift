import AppKit

let output = URL(fileURLWithPath: CommandLine.arguments[1])
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let ctx = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.current = ctx
        let g = ctx.cgContext
        g.scaleBy(x: CGFloat(pixels) / 128, y: CGFloat(pixels) / 128)
        g.setFillColor(NSColor(srgbRed: 0.105, green: 0.091, blue: 0.125, alpha: 1).cgColor)
        g.addPath(
            CGPath(
                roundedRect: CGRect(x: 6, y: 6, width: 116, height: 116), cornerWidth: 27, cornerHeight: 27,
                transform: nil))
        g.fillPath()
        g.translateBy(x: -10, y: 0)
        g.concatenate(CGAffineTransform(a: 1, b: 0, c: 0.20, d: 1, tx: 0, ty: 0))
        g.setFillColor(NSColor(srgbRed: 0.98, green: 0.49, blue: 0.69, alpha: 1).cgColor)
        for (x, y, h) in [(32, 33, 38), (50, 33, 62), (68, 24, 55), (86, 49, 37)] {
            g.addPath(
                CGPath(
                    roundedRect: CGRect(x: x, y: y, width: 11, height: h), cornerWidth: 4, cornerHeight: 4,
                    transform: nil))
            g.fillPath()
        }
        let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using: .png, properties: [:])!.write(
            to: output.appendingPathComponent(name))
    }
}
