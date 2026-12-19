import AppKit
import CoreText

let S: CGFloat = 1024
let raum = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: Int(S), height: Int(S), bitsPerComponent: 8, bytesPerRow: 0, space: raum,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
func farbe(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor { CGColor(colorSpace: raum, components: [r, g, b, a])! }
func hex(_ h: UInt32, _ a: CGFloat = 1) -> CGColor { farbe(CGFloat(h >> 16 & 0xff) / 255, CGFloat(h >> 8 & 0xff) / 255, CGFloat(h & 0xff) / 255, a) }
func verlauf(_ f: [CGColor], _ l: [CGFloat]? = nil) -> CGGradient { CGGradient(colorsSpace: raum, colors: f as CFArray, locations: l)! }
func P(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }
func rund(_ r: CGRect, _ e: CGFloat) -> CGPath { CGPath(roundedRect: r, cornerWidth: e, cornerHeight: e, transform: nil) }
func fuellen(_ pfad: CGPath, _ v: CGGradient, von a: CGPoint, bis b: CGPoint) {
    ctx.saveGState(); ctx.addPath(pfad); ctx.clip(); ctx.drawLinearGradient(v, start: a, end: b, options: []); ctx.restoreGState()
}
func flaeche(_ pfad: CGPath, _ f: CGColor, schatten: CGColor? = nil, versatz: CGSize = .zero, weich: CGFloat = 0) {
    ctx.saveGState(); if let s = schatten { ctx.setShadow(offset: versatz, blur: weich, color: s) }
    ctx.addPath(pfad); ctx.setFillColor(f); ctx.fillPath(); ctx.restoreGState()
}
func zeile(_ x: CGFloat, _ y: CGFloat, _ b: CGFloat, _ h: CGFloat, _ f: CGColor) { flaeche(rund(CGRect(x: x, y: y, width: b, height: h), h / 2), f) }
func funke(_ m: CGPoint, _ r: CGFloat, _ f: CGColor, schein: CGColor) {
    let k = r * 0.13, p = CGMutablePath()
    p.move(to: P(m.x, m.y + r))
    p.addQuadCurve(to: P(m.x + r, m.y), control: P(m.x + k, m.y + k))
    p.addQuadCurve(to: P(m.x, m.y - r), control: P(m.x + k, m.y - k))
    p.addQuadCurve(to: P(m.x - r, m.y), control: P(m.x - k, m.y - k))
    p.addQuadCurve(to: P(m.x, m.y + r), control: P(m.x - k, m.y + k))
    flaeche(p, f, schatten: schein, weich: r * 0.7)
    flaeche(p, f)
}
func text(_ s: String, _ font: CTFont, _ f: CGColor, mitte m: CGPoint) {
    let attr = NSAttributedString(string: s, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font,
                                                          NSAttributedString.Key(kCTForegroundColorAttributeName as String): f])
    let zeile = CTLineCreateWithAttributedString(attr), b = CTLineGetImageBounds(zeile, ctx)
    ctx.textPosition = P(m.x - b.midX, m.y - b.midY); CTLineDraw(zeile, ctx)
}

let feld = CGRect(x: 100, y: 100, width: 824, height: 824)
let grundPfad = rund(feld, 186)
func grund(oben: CGColor, unten: CGColor, schein: CGColor, scheinMitte: CGPoint) {
    flaeche(grundPfad, farbe(0.04, 0.05, 0.10), schatten: farbe(0, 0, 0, 0.45), versatz: CGSize(width: 0, height: -10), weich: 28)
    ctx.saveGState(); ctx.addPath(grundPfad); ctx.clip()
    ctx.drawLinearGradient(verlauf([oben, unten]), start: P(512, 924), end: P(512, 100), options: [])
    ctx.drawRadialGradient(verlauf([schein, schein.copy(alpha: 0)!]), startCenter: scheinMitte, startRadius: 0, endCenter: scheinMitte, endRadius: 440, options: [])
}
func speichern() {
    ctx.restoreGState()
    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
}

grund(oben: farbe(0.10, 0.16, 0.24), unten: farbe(0.03, 0.05, 0.08), schein: hex(0x5aa7ea, 0.30), scheinMitte: P(512, 520))

let L: CGFloat = 196, R: CGFloat = 828, U: CGFloat = 236
let oben: CGFloat = 676, reiterOben: CGFloat = 730, reiterEnde: CGFloat = 424
let hinten = CGMutablePath()
hinten.move(to: P(L, U + 44))
hinten.addArc(tangent1End: P(L, reiterOben), tangent2End: P(L + 40, reiterOben), radius: 34)
hinten.addLine(to: P(reiterEnde - 34, reiterOben))
hinten.addCurve(to: P(reiterEnde + 36, oben), control1: P(reiterEnde + 2, reiterOben), control2: P(reiterEnde, oben))
hinten.addArc(tangent1End: P(R, oben), tangent2End: P(R, U), radius: 40)
hinten.addArc(tangent1End: P(R, U), tangent2End: P(L, U), radius: 44)
hinten.addArc(tangent1End: P(L, U), tangent2End: P(L, reiterOben), radius: 44)
hinten.closeSubpath()
flaeche(hinten, hex(0x3d8ad8), schatten: farbe(0, 0, 0, 0.5), versatz: CGSize(width: 0, height: -16), weich: 36)
fuellen(hinten, verlauf([hex(0x52a3ec), hex(0x2c70c2)]), von: P(0, reiterOben), bis: P(0, U))

ctx.saveGState()
ctx.translateBy(x: 520, y: 560); ctx.rotate(by: 0.075); ctx.translateBy(x: -520, y: -560)
flaeche(rund(CGRect(x: 318, y: 380, width: 390, height: 392), 14), hex(0xd9e2ee), schatten: farbe(0, 0, 0, 0.25), versatz: CGSize(width: 0, height: -4), weich: 10)
ctx.restoreGState()

let brief = CGRect(x: 322, y: 360, width: 396, height: 450)
flaeche(rund(brief, 16), hex(0xffffff), schatten: farbe(0, 0, 0, 0.30), versatz: CGSize(width: 0, height: -6), weich: 14)
zeile(360, 752, 150, 24, hex(0x3b4656))
zeile(360, 716, 236, 15, hex(0xc3c9d2))
flaeche(rund(CGRect(x: 346, y: 654, width: 276, height: 42), 11), hex(0xffb340, 0.9))
zeile(360, 668, 206, 15, hex(0x7a4700))
zeile(360, 628, 300, 15, hex(0xc3c9d2))

let vOben: CGFloat = 606
let vorne = CGMutablePath()
vorne.move(to: P(L, U + 44))
vorne.addArc(tangent1End: P(L, vOben), tangent2End: P(R, vOben), radius: 26)
vorne.addArc(tangent1End: P(R, vOben), tangent2End: P(R, U), radius: 26)
vorne.addArc(tangent1End: P(R, U), tangent2End: P(L, U), radius: 44)
vorne.addArc(tangent1End: P(L, U), tangent2End: P(L, vOben), radius: 44)
vorne.closeSubpath()
flaeche(vorne, hex(0x8ccaf7), schatten: farbe(0.02, 0.10, 0.25, 0.45), versatz: CGSize(width: 0, height: 8), weich: 22)
fuellen(vorne, verlauf([hex(0xa9d9fc), hex(0x68b3f1)]), von: P(0, vOben), bis: P(0, U))
ctx.saveGState(); ctx.addPath(vorne); ctx.clip()
ctx.setStrokeColor(farbe(1, 1, 1, 0.6)); ctx.setLineWidth(6)
ctx.move(to: P(L + 24, vOben - 3)); ctx.addLine(to: P(R - 24, vOben - 3)); ctx.strokePath()
ctx.restoreGState()

funke(P(794, 818), 66, hex(0xfff4dc), schein: hex(0xffb340, 0.95))
funke(P(868, 722), 26, hex(0xfff4dc), schein: hex(0xffb340, 0.9))
speichern()
