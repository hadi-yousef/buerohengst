import Foundation
import Vision
import ImageIO
import CoreGraphics
import CoreText
import UniformTypeIdentifiers


func stderrSchreiben(_ s: String) { FileHandle.standardError.write(Data((s + "\n").utf8)) }

func jsonZeile(_ obj: [String: Any]) {
    let daten = (try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]))
        ?? Data("{\"fehler\":\"Ausgabe nicht lesbar\"}".utf8)
    FileHandle.standardOutput.write(daten + Data("\n".utf8))
    fflush(stdout)
}

struct HelferFehler: Error { let text: String }


struct Stueck { var text: String; var x: Double; var y: Double; var b: Double; var h: Double; var sicher: Double
    var mitteY: Double { y + h / 2 } }

func bildLaden(_ pfad: String) throws -> (CGImage, CGImagePropertyOrientation) {
    guard let quelle = CGImageSourceCreateWithURL(URL(fileURLWithPath: pfad) as CFURL, nil),
          CGImageSourceGetCount(quelle) > 0,
          let bild = CGImageSourceCreateImageAtIndex(quelle, 0, nil) else {
        throw HelferFehler(text: "Bild nicht lesbar")
    }
    var ausrichtung = CGImagePropertyOrientation.up
    if let eig = CGImageSourceCopyPropertiesAtIndex(quelle, 0, nil) as? [CFString: Any],
       let roh = eig[kCGImagePropertyOrientation] as? UInt32,
       let o = CGImagePropertyOrientation(rawValue: roh) { ausrichtung = o }
    return (bild, ausrichtung)
}

func ocrAnfrage(_ pfad: String) throws -> [String: Any] {
    let (bild, ausrichtung) = try bildLaden(pfad)
    let quer = ausrichtung.rawValue >= 5
    let breite = Double(quer ? bild.height : bild.width), hoehe = Double(quer ? bild.width : bild.height)

    let anfrage = VNRecognizeTextRequest()
    anfrage.recognitionLevel = .accurate
    anfrage.recognitionLanguages = ["de-DE", "en-US"]
    anfrage.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: bild, orientation: ausrichtung, options: [:])
    try handler.perform([anfrage])

    var stuecke: [Stueck] = []
    for beob in anfrage.results ?? [] {
        guard let kand = beob.topCandidates(1).first else { continue }
        let r = beob.boundingBox
        stuecke.append(Stueck(text: kand.string, x: Double(r.minX) * breite, y: (1 - Double(r.maxY)) * hoehe,
                              b: Double(r.width) * breite, h: Double(r.height) * hoehe, sicher: Double(kand.confidence)))
    }

    stuecke.sort { $0.mitteY < $1.mitteY }
    var gruppen: [[Stueck]] = []
    for s in stuecke {
        var gefunden = -1
        for (i, g) in gruppen.enumerated() {
            let oben = g.map { $0.y }.min()!, unten = g.map { $0.y + $0.h }.max()!
            let mitte = (oben + unten) / 2
            if s.mitteY >= oben && s.mitteY <= unten && mitte >= s.y && mitte <= s.y + s.h { gefunden = i; break }
        }
        if gefunden >= 0 { gruppen[gefunden].append(s) } else { gruppen.append([s]) }
    }
    gruppen.sort { ($0.map { $0.y }.min()!) < ($1.map { $0.y }.min()!) }

    var zeilen: [[String: Any]] = []
    var texte: [String] = []
    for g in gruppen {
        let teile = g.sorted { $0.x < $1.x }
        var text = teile[0].text
        for i in teile.indices.dropFirst() {
            let vorher = teile[i - 1]
            let luecke = teile[i].x - (vorher.x + vorher.b)
            text += luecke > max(vorher.h, teile[i].h) ? "   " : " "
            text += teile[i].text
        }
        let x0 = teile.map { $0.x }.min()!, y0 = teile.map { $0.y }.min()!
        let x1 = teile.map { $0.x + $0.b }.max()!, y1 = teile.map { $0.y + $0.h }.max()!
        let sicher = teile.map { $0.sicher }.min()!
        zeilen.append(["text": text, "x": x0.rounded(), "y": y0.rounded(), "b": (x1 - x0).rounded(), "h": (y1 - y0).rounded(),
                       "sicher": (sicher * 100).rounded() / 100])
        texte.append(text)
    }
    return ["text": texte.joined(separator: "\n"), "zeilen": zeilen, "breite": breite.rounded(), "hoehe": hoehe.rounded()]
}

func ocrDauerlauf() {
    while let zeile = readLine() {
        autoreleasepool {
            do {
                guard let daten = zeile.data(using: .utf8),
                      let befehl = try JSONSerialization.jsonObject(with: daten) as? [String: Any],
                      let pfad = befehl["pfad"] as? String, !pfad.isEmpty else {
                    throw HelferFehler(text: "Anfrage ohne Pfad")
                }
                jsonZeile(try ocrAnfrage(pfad))
            } catch let e as HelferFehler {
                jsonZeile(["fehler": e.text])
            } catch {
                jsonZeile(["fehler": "Erkennung gescheitert: \(error.localizedDescription)"])
            }
        }
    }
}


func probeBild(ziel: String, breite: Int, hoehe: Int, text: String) throws {
    guard breite > 0, hoehe > 0, breite <= 8000, hoehe <= 8000,
          let kontext = CGContext(data: nil, width: breite, height: hoehe, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw HelferFehler(text: "Größe ungültig") }
    kontext.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    kontext.fill(CGRect(x: 0, y: 0, width: breite, height: hoehe))

    let zeilen = text.replacingOccurrences(of: "\\n", with: "\n").replacingOccurrences(of: "\\t", with: "\t").components(separatedBy: "\n")
    let schrift = max(12.0, min(40.0, Double(hoehe) / (Double(zeilen.count) * 1.8 + 2.5)))
    let font = CTFontCreateUIFontForLanguage(.system, CGFloat(schrift), nil)
        ?? CTFontCreateWithName("Helvetica" as CFString, CGFloat(schrift), nil)
    let attribute: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true,
    ]
    kontext.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    let rand = schrift * 1.2
    func zeichnen(_ s: String, x: Double, y: Double) {
        let linie = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: attribute))
        kontext.textPosition = CGPoint(x: x, y: y)
        CTLineDraw(linie, kontext)
    }
    func breiteVon(_ s: String) -> Double {
        let linie = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: attribute))
        return Double(CTLineGetTypographicBounds(linie, nil, nil, nil))
    }
    for (i, z) in zeilen.enumerated() {
        let y = Double(hoehe) - rand - schrift - Double(i) * schrift * 1.8
        let teile = z.components(separatedBy: "\t")
        zeichnen(teile[0], x: rand, y: y)
        if teile.count > 1 {
            let rest = teile.dropFirst().joined(separator: " ")
            zeichnen(rest, x: Double(breite) - rand - breiteVon(rest), y: y)
        }
    }
    guard let bild = kontext.makeImage(),
          let ziel = CGImageDestinationCreateWithURL(URL(fileURLWithPath: ziel) as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { throw HelferFehler(text: "Ziel nicht beschreibbar") }
    CGImageDestinationAddImage(ziel, bild, nil)
    guard CGImageDestinationFinalize(ziel) else { throw HelferFehler(text: "PNG nicht geschrieben") }
}


let args = Array(CommandLine.arguments.dropFirst())
func nutzung() -> Never {
    stderrSchreiben("Aufruf: buerohengst-helfer ocr | probe-bild <ziel.png> <breite> <hoehe> <text>")
    exit(2)
}
guard let befehl = args.first else { nutzung() }
do {
    switch befehl {
    case "ocr":
        ocrDauerlauf()
    case "probe-bild":
        guard args.count == 5, let b = Int(args[2]), let h = Int(args[3]) else { nutzung() }
        try probeBild(ziel: args[1], breite: b, hoehe: h, text: args[4])
    default:
        nutzung()
    }
} catch let e as HelferFehler {
    stderrSchreiben(e.text); exit(1)
} catch {
    stderrSchreiben("Fehler: \(error.localizedDescription)"); exit(1)
}
