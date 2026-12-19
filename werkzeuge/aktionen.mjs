import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anrede } from './nutzer.mjs';

export const NAME = /^[a-z][a-z0-9_]{1,39}$/;
export const STUFEN = ['harmlos', 'fragt'];
export const VORBEHALTEN = ['* /api/app/agent', '* /api/app/agent/*', 'POST /api/app/agenten/*', '* /api/app/fenster', '* /api/app/fenster/*', '* /api/app/aktionen', '* /api/app/aktionen/*', 'POST /api/app/einstellungen', 'POST /api/app/fragen/*'];
export const WEG = /^(GET|POST|PUT|PATCH|DELETE) (\/api\/[\w\-./:*]*)$/;
const NUR_LESEN = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const kurz = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
function felder(o = {}) {
  const props = {}, pflicht = [];
  for (const [k0, v] of Object.entries(o)) {
    const frei = k0.startsWith('?'), k = frei ? k0.slice(1) : k0, [b, typ = 'string'] = Array.isArray(v) ? v : [v];
    props[k] = { type: typ, description: kurz(b, 300), ...(typ === 'array' ? { items: { type: 'string' } } : {}) }; if (!frei) pflicht.push(k);
  }
  return { type: 'object', properties: props, ...(pflicht.length ? { required: pflicht } : {}) };
}

function eingebaut(N, bereiche) {
  const b = (id) => bereiche.find((x) => x.id === id);
  const bereichName = (id) => b(id)?.name ?? kurz(id, 40);
  const w = [
    { name: 'frage_stellen', ort: 'chat', aendert: false,
      beschreibung: `Stellt ${N.wem} eine Rückfrage als Karte (im Chat oder im Fenster der Engine). Er antwortet mit einem Klick auf eine der Antworten oder schreibt selbst etwas. Nimm es für jede Frage mit festen Antworten, statt im Text zu fragen, und arbeite erst mit seiner Antwort weiter. Ergebnis: { ok, antwort }.`,
      schema: { type: 'object', properties: {
        frage: { type: 'string', description: 'Die Frage, ein kurzer Satz' },
        antworten: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 6, description: '2 bis 6 kurze Antworten zum Antippen, z. B. ["Ja", "Nein"]' },
        kopf: { type: 'string', description: 'Stichwort über der Frage (freiwillig, höchstens drei Wörter)' } }, required: ['frage', 'antworten'] },
      satz: (a) => `fragt dich: ${kurz(a.frage, 200) || 'eine Frage mit Auswahl'}` },
    { name: 'ansicht_lesen', ort: 'seite', aendert: false, beschreibung: `Beschreibt kurz, was ${N.wer} gerade in der App sieht: Bereich, gewählter Eintrag, offene Blätter.`,
      schema: felder(), satz: () => 'sieht nach, was du siehst' },
    { name: 'zustand_lesen', ort: 'seite', aendert: false,
      beschreibung: 'Liest den Zustand der offenen App: Bereich, die gewählte Zeile links mit allen wählbaren Zeilen (links.angebot) und die Werte, die der Bereich selbst meldet. Ergebnis: { ok, zustand }.',
      schema: felder(), satz: () => 'liest den Zustand der App' },
    { name: 'zustand_setzen', ort: 'seite', aendert: true,
      beschreibung: `Ändert den Zustand der offenen App: Bereich wechseln, eine Zeile links wählen (ein Wert aus links.angebot von zustand_lesen) und Werte, die der Bereich kennt. Im Agent-Chat erlaubt ${N.wer} es auf einer Karte, außer er hat dir das Arbeiten ohne Karte erlaubt. Ergebnis: { ok, zustand }.`,
      schema: { type: 'object', properties: {
        ...(bereiche.length ? { bereich: { type: 'string', enum: bereiche.map((x) => x.id) } } : {}),
        links: { type: 'string', description: 'Wert der Zeile links (links.angebot[].wert aus zustand_lesen)' },
        werte: { type: 'object', description: 'Werte, die der Bereich selbst kennt (zustand.bereichWerte aus zustand_lesen)' } } },
      satz: (a) => `ändert die Ansicht: ${[a.bereich && `öffnet ${bereichName(a.bereich)}`, a.links && `wählt ${kurz(a.links, 60)}`, a.werte && 'setzt Werte'].filter(Boolean).join(', ') || 'nichts'}`,
      pruefen: (a) => (a.bereich !== undefined && !b(a.bereich) ? `Bereich unbekannt: ${kurz(a.bereich, 40)}. Möglich: ${bereiche.map((x) => x.id).join(', ')}`
        : a.bereich === undefined && a.links === undefined && a.werte === undefined ? 'zustand_setzen braucht bereich, links oder werte.' : '') },
    ...(bereiche.length ? [{ name: 'ansicht_oeffnen', ort: 'seite', aendert: false,
      beschreibung: `Öffnet einen Bereich der App: ${bereiche.map((x) => `${x.id} (${x.name})`).join(', ')}. Ergebnis: was ${N.wer} danach sieht.`,
      schema: { type: 'object', properties: { bereich: { type: 'string', enum: bereiche.map((x) => x.id) } }, required: ['bereich'] },
      satz: (a) => `öffnet ${b(a.bereich)?.name ?? (kurz(a.bereich, 40) || 'einen Bereich')}`,
      pruefen: (a) => (b(a.bereich) ? '' : `Bereich unbekannt: ${kurz(a.bereich, 40) || '(leer)'}. Möglich: ${bereiche.map((x) => x.id).join(', ')}`) }] : []),

    { name: 'engine_lesen', weg: 'GET /api/engine', beschreibung: 'Name, Zweck und Bereiche dieser Engine.', satz: 'liest, was die Engine kann' },
    { name: 'engine_stand_lesen', weg: 'GET /api/app/neustart', beschreibung: 'Stand der Prozesse der Engine: Wächter, Web-Server, Agenten-Dienst (laufen sie, ist der Code aktuell).', satz: 'liest den Stand der Engine' },
    { name: 'engine_neustarten', weg: 'POST /api/app/neustart', stufe: 'fragt', eingabe: { '?dienst': ['true: auch den Agenten-Dienst neu starten (wartet, bis kein Chat arbeitet)', 'boolean'] },
      beschreibung: `Startet den Web-Server der Engine neu, damit geänderter Code gilt (laufende Chats bleiben). ${N.Wer} erlaubt es jedes Mal auf einer Karte.`, satz: 'startet die Engine neu' },
    { name: 'agenten_lesen', weg: 'GET /api/app/agenten', beschreibung: 'Welche Agenten gerade in diesem Projekt arbeiten, warten oder fertig sind (Agenten-Wand).', satz: 'sieht nach, welche Agenten arbeiten' },
    { name: 'einstellungen_lesen', weg: 'GET /api/app/einstellungen', beschreibung: 'Einstellungen der Engine: Vorgabe des Agent-Chats, Werkzeuge des Rechners, Git.', satz: 'liest die Einstellungen' },
    { name: 'werkstatt_lesen', weg: 'GET /api/app/werkstatt', beschreibung: 'Stände der Werkstatt live: welche Arbeiten laufen, ihre Schritte und Bilder.', satz: 'liest die Werkstatt' },
    { name: 'wahlkarten_lesen', weg: 'GET /api/app/fragen', beschreibung: `Offene und eben beantwortete Wahlkarten (Fragen an ${N.wen}).`, satz: 'liest die Wahlkarten' },

    { name: 'lager_lesen', weg: 'GET /api/app/lager', bereich: 'lager', beschreibung: 'Alle Einträge im Lager mit Kennung (id), Titel, Art und Gruppe.', satz: 'liest das Lager' },
    { name: 'lager_neu', weg: 'POST /api/app/lager/neu', bereich: 'lager', eingabe: { titel: 'Titel des Eintrags', '?art': 'Art, ein Wort', '?beschreibung': 'Beschreibung' },
      beschreibung: 'Legt einen neuen Eintrag im Lager an (Gruppe „In Arbeit“). Ergebnis: { eintrag } mit seiner Kennung.', satz: 'legt im Lager »{titel}« an',
      zeigt: { bereich: 'lager', markiere: 'eintrag.id' } },
    { name: 'lager_oeffnen', weg: 'POST /api/app/lager/:id/oeffnen', bereich: 'lager', eingabe: { id: 'Kennung des Eintrags (lager_lesen)' },
      beschreibung: 'Öffnet die Datei oder den Ordner eines Lager-Eintrags mit dem Standardprogramm auf diesem Rechner.', satz: 'öffnet im Lager »{id}«' },
    { name: 'lager_im_finder', weg: 'POST /api/app/lager/:id/finder', bereich: 'lager', eingabe: { id: 'Kennung des Eintrags (lager_lesen)' },
      beschreibung: 'Zeigt einen Lager-Eintrag im Finder (Windows: Explorer).', satz: 'zeigt »{id}« im Finder' },

    { name: 'assets_lesen', weg: 'GET /api/app/assets', bereich: 'assets', beschreibung: 'Alle Assets mit Kennung (id), Art und Kategorie.', satz: 'liest die Assets' },
    { name: 'asset_oeffnen', weg: 'POST /api/app/assets/oeffnen', bereich: 'assets', eingabe: { id: 'Kennung des Assets (assets_lesen)' },
      beschreibung: 'Öffnet ein Asset mit dem Standardprogramm.', satz: 'öffnet das Asset »{id}«' },
    { name: 'asset_im_finder', weg: 'POST /api/app/assets/finder', bereich: 'assets', eingabe: { '?id': 'Kennung des Assets; ohne: der Ordner der Assets' },
      beschreibung: 'Zeigt ein Asset (oder den Ordner der Assets) im Finder.', satz: (a) => (a.id ? `zeigt das Asset »${kurz(a.id, 60)}« im Finder` : 'zeigt den Ordner der Assets') },
    { name: 'asset_in_blender', weg: 'POST /api/app/assets/blender', bereich: 'assets', eingabe: { id: 'Kennung eines 3D-Modells (assets_lesen, art 3d)' },
      beschreibung: 'Öffnet ein 3D-Modell in Blender (die .blend des Eintrags, sonst das Modell importiert).', satz: 'öffnet »{id}« in Blender' },
    { name: 'aufbau_im_finder', bereich: 'lager', weg: 'POST /api/app/finder', abfrage: ['pfad'], eingabe: { pfad: 'ausgabe/aufbauten/<aufbau>/<datei>' },
      beschreibung: 'Zeigt eine Datei eines Aufbaus im Finder.', satz: 'zeigt {pfad} im Finder' },

    { name: 'kurse_lesen', bereich: 'lager', weg: 'GET /api/app/education', beschreibung: 'Alle Kurse und Lernpläne (Lager › Lernen).', satz: 'liest die Kurse' },
    { name: 'kurs_notiz_lesen', bereich: 'lager', weg: 'GET /api/app/education/notiz', eingabe: { kurs: 'Kennung des Kurses', datum: 'Kurstag JJJJ-MM-TT', fach: 'Fach' },
      beschreibung: 'Liest die Notiz eines Kurstags.', satz: 'liest die Notiz {datum} · {fach}' },
    { name: 'kurs_notiz_schreiben', bereich: 'lager', weg: 'POST /api/app/education/notiz', eingabe: { kurs: 'Kennung des Kurses', datum: 'Kurstag JJJJ-MM-TT', fach: 'Fach', text: 'ganzer neuer Text der Notiz' },
      beschreibung: 'Schreibt die Notiz eines Kurstags (ersetzt den Text).', satz: 'schreibt die Notiz {datum} · {fach}' },
    { name: 'kurs_importieren', bereich: 'lager', weg: 'POST /api/app/education/import', eingabe: { name: 'Dateiname mit Endung', inhalt: 'Inhalt der Datei als Base64', '?speichern': ['true: speichern, sonst nur Vorschau', 'boolean'], '?titel': 'Titel', '?kurs': 'Kurs, zu dem ein Lernplan gehört' },
      beschreibung: 'Liest einen Kurs oder Lernplan aus einer Datei ein (erst Vorschau, mit speichern: true ablegen).', satz: 'liest den Kurs »{name}« ein' },
    { name: 'kurs_entfernen', bereich: 'lager', weg: 'POST /api/app/education/entfernen', stufe: 'fragt', eingabe: { kurs: 'Kennung des Kurses' },
      beschreibung: `Legt einen eigenen Kurs in den Papierkorb. ${N.Wer} erlaubt es jedes Mal auf einer Karte.`, satz: 'legt den Kurs »{kurs}« in den Papierkorb' },
    { name: 'kurs_skript_merken', bereich: 'lager', weg: 'POST /api/app/education/skript', eingabe: { kurs: 'Kennung des Kurses', fach: 'Fach', pfad: 'Pfad des Skripts (PDF)' },
      beschreibung: 'Merkt sich ein Skript (PDF) zu einem Fach des Kurses.', satz: 'merkt sich das Skript für {fach}' },

    { name: 'notizbuecher_lesen', bereich: 'lager', weg: 'GET /api/app/notizbuecher', beschreibung: 'Alle Notizbücher mit ihren Notizen.', satz: 'liest die Notizbücher' },
    { name: 'notiz_lesen', bereich: 'lager', weg: 'GET /api/app/notizbuecher/notiz', eingabe: { buch: 'Kennung des Notizbuchs', notiz: 'Kennung der Notiz' }, beschreibung: 'Liest eine Notiz.', satz: 'liest die Notiz »{notiz}«' },
    { name: 'notizen_suchen', bereich: 'lager', weg: 'GET /api/app/notizbuecher/suche', eingabe: { q: 'Suchtext', '?buch': 'nur in diesem Notizbuch' }, beschreibung: 'Sucht in allen Notizen.', satz: 'sucht »{q}« in den Notizen' },
    { name: 'notizbuch_neu', bereich: 'lager', weg: 'POST /api/app/notizbuecher/neu', eingabe: { titel: 'Titel des Notizbuchs' }, beschreibung: 'Legt ein neues Notizbuch an.', satz: 'legt das Notizbuch »{titel}« an' },
    { name: 'notiz_schreiben', bereich: 'lager', weg: 'POST /api/app/notizbuecher/notiz', eingabe: { buch: 'Kennung des Notizbuchs', '?notiz': 'Kennung der Notiz; ohne: neue Notiz', text: 'ganzer Text (Markdown)', '?basis': 'Stand aus notiz_lesen, damit nichts überschrieben wird' },
      beschreibung: 'Schreibt eine Notiz (neu oder ganzer Text ersetzt).', satz: 'schreibt eine Notiz in »{buch}«' },
    { name: 'notizbuch_umbenennen', bereich: 'lager', weg: 'POST /api/app/notizbuecher/umbenennen', eingabe: { buch: 'Kennung des Notizbuchs', titel: 'neuer Titel' }, beschreibung: 'Benennt ein Notizbuch um.', satz: 'benennt »{buch}« in »{titel}« um' },
    { name: 'notiz_leer_entfernen', bereich: 'lager', weg: 'POST /api/app/notizbuecher/weg', eingabe: { buch: 'Kennung des Notizbuchs', notiz: 'Kennung der Notiz', '?basis': 'Stand' },
      beschreibung: 'Entfernt eine leere Notiz (nur wenn sie leer ist).', satz: 'entfernt die leere Notiz »{notiz}«' },
    { name: 'notiz_in_papierkorb', bereich: 'lager', weg: 'POST /api/app/notizbuecher/papierkorb', stufe: 'fragt', eingabe: { buch: 'Kennung des Notizbuchs', '?notiz': 'Kennung der Notiz; ohne: das ganze Notizbuch' },
      beschreibung: `Legt eine Notiz oder ein ganzes Notizbuch in den Papierkorb. ${N.Wer} erlaubt es jedes Mal auf einer Karte.`, satz: (a) => (a.notiz ? `legt die Notiz »${kurz(a.notiz, 60)}« in den Papierkorb` : `legt das Notizbuch »${kurz(a.buch, 60)}« in den Papierkorb`) },
    { name: 'notiz_im_finder', bereich: 'lager', weg: 'POST /api/app/notizbuecher/finder', eingabe: { buch: 'Kennung des Notizbuchs', '?notiz': 'Kennung der Notiz' }, beschreibung: 'Zeigt eine Notiz oder ein Notizbuch im Finder.', satz: 'zeigt »{buch}« im Finder' },

    { name: 'werkstatt_melden', befehl: ['node', 'werkzeuge/stand.mjs', '{id}', '{text}', '{--schritt:schritt}', '{--von:von}', '{--titel:titel}', '{--bild:bild...}', '{--video:video}', '{--fehler:fehler}', '{--fertig:fertig}'],
      eingabe: { id: 'Kennung der Arbeit (a–z, 0–9, -)', text: 'was gerade passiert, ein Satz', '?schritt': ['Schritt n', 'number'], '?von': ['von m Schritten', 'number'], '?titel': 'Name der Arbeit',
        '?bild': ['Bilder im Ordner der Arbeit (ausgabe/werkstatt/<id>/)', 'array'], '?video': 'Video im Ordner der Arbeit', '?fehler': ['true: Schritt ging schief', 'boolean'], '?fertig': ['true: Arbeit fertig', 'boolean'] },
      beschreibung: `Zeigt einen Arbeitsschritt live in der Werkstatt (werkzeuge/stand.mjs). ${N.Wer} sieht ihn sofort. Schritte mit schritt/von, Bilder aus dem Ordner der Arbeit.`, satz: 'meldet in der Werkstatt: {text}', warten: 20 },
    { name: 'wahlkarte_neu', befehl: ['node', 'werkzeuge/frage.mjs', 'neu', '{titel}', '{--frage:frage}', '{--wahl:wahl...}', '{--empfehlung:empfehlung}', '{--wunsch:wunsch}'],
      eingabe: { titel: 'Titel der Karte', frage: 'die Frage', wahl: ['Wahlen wie "A=Text" (2 bis 6)', 'array'], '?empfehlung': 'Buchstabe der Empfehlung', '?wunsch': 'Nummer des Wunsches' },
      beschreibung: `Legt eine Wahlkarte für ${N.wen} an (werkzeuge/frage.mjs): eine Frage mit Wahlen, die stehen bleibt, bis er antwortet. Für kurze Rückfragen mit Antwort sofort: frage_stellen.`, satz: 'legt die Wahlkarte »{titel}« an', warten: 20 },
    { name: 'pflicht_pruefen', befehl: ['node', 'werkzeuge/check.mjs'], frist: 1800,
      beschreibung: 'Startet die Pflichtprüfung (npm run check): Syntax, engine.json, Werkzeuge, Probelauf, alle Tests. Läuft sie länger als die Wartezeit, kommt eine Kennung des Laufs: Stand mit befehl_stand, Abbruch mit befehl_abbrechen.', satz: 'startet die Pflichtprüfung' },
    { name: 'aufbau_eintragen', bereich: 'lager', befehl: ['node', 'werkzeuge/aufbau.mjs', 'eintragen', '{quelle}'], eingabe: { quelle: 'Pfad der Quelle (JSON eines Aufbaus)' },
      beschreibung: 'Trägt einen Aufbau aus einer JSON-Datei ein (Lager › Aufbauten, werkzeuge/aufbau.mjs).', satz: 'trägt den Aufbau {quelle} ein' },
    { name: 'render_stufe', bereich: 'render', befehl: ['node', '3d/werkzeuge/3d.mjs', 'stufe', '--skript', '{skript}', '--id', '{id}', '{stufe}'],
      eingabe: { skript: 'Welt-Skript (Python, endet mit BS.film_rendern())', id: 'Kennung der 3D-Arbeit', stufe: 'skizze | entwurf | vorschau | final | master' }, frist: 7200,
      stufeVon: (a) => (['final', 'master'].includes(a.stufe) ? 'fragt' : 'harmlos'),
      beschreibung: `Rechnet eine Render-Stufe einer 3D-Welt mit Blender (npm run 3d -- stufe). Erst Skizze und Entwurf; Final und Master fragen ${N.wen} mit einer Karte.`, satz: 'rechnet »{id}« in Stufe {stufe}' },

    { name: 'render_lesen', weg: 'GET /api/app/stufen', bereich: 'render', beschreibung: '3D-Arbeiten mit ihren Render-Stufen (Skizze, Entwurf, Vorschau, Final, Master).', satz: 'liest die 3D-Arbeiten' },
    { name: 'render_arbeit_lesen', weg: 'GET /api/app/stufen/:id', bereich: 'render', eingabe: { id: 'Kennung der 3D-Arbeit' }, beschreibung: 'Stand aller Stufen einer 3D-Arbeit.', satz: 'liest die 3D-Arbeit »{id}«' },
    { name: 'render_starten', weg: 'POST /api/app/stufen/:id/starten', bereich: 'render', eingabe: { id: 'Kennung der 3D-Arbeit', stufe: 'skizze | entwurf | vorschau | final | master' },
      stufeVon: (a) => (['final', 'master'].includes(a.stufe) ? 'fragt' : 'harmlos'),
      beschreibung: `Rechnet die nächste Render-Stufe mit Blender. Final und Master fragen ${N.wen} vorher mit einer Karte.`, satz: 'rechnet »{id}« in Stufe {stufe}' },
    { name: 'render_stoppen', weg: 'POST /api/app/stufen/:id/stoppen', bereich: 'render', eingabe: { id: 'Kennung der 3D-Arbeit', stufe: 'Stufe, die gerade läuft' },
      beschreibung: 'Stoppt die laufende Render-Stufe.', satz: 'stoppt »{id}«' },
  ];
  return w;
}

export const KEIN_WERKZEUG = [
  { weg: '* /api/app/agent', grund: 'Agent-Chat selbst: Nachrichten, Karten und Rechte gibt nur der Nutzer im Fenster (F-075, F-149)' },
  { weg: '* /api/app/agent/*', grund: 'Agent-Chat selbst: Nachrichten, Karten und Rechte gibt nur der Nutzer im Fenster (F-075, F-149); App-Werkzeuge des Chats laufen über …/aktion mit eigenem Schlüssel' },
  { weg: 'GET /api/app/agenten/*', grund: 'Verlauf und Bilder einer Sitzung für die Agenten-Wand' },
  { weg: 'POST /api/app/agenten/*', grund: 'Antworten an T3-Chats und Abhaken gibt nur der Nutzer im Fenster (F-075)' },
  { weg: '* /api/app/fenster', grund: 'Fenster-Schlüssel (F-149): nie für Agenten' },
  { weg: '* /api/app/fenster/*', grund: 'Fenster-Schlüssel (F-149): nie für Agenten' },
  { weg: 'POST /api/app/einstellungen', grund: 'Vorgabe der Rechte neuer Gespräche: nur der Nutzer im Fenster (F-075)' },
  { weg: '* /api/app/fragen/*', grund: 'Wahlkarten beantworten und weitergeben: nur der Nutzer im Fenster (F-075); neue Wahlkarten mit node werkzeuge/frage.mjs' },
  { weg: '* /api/app/aktionen', grund: 'die Werkzeuge selbst: Live-Anzeige und Karten im Fenster' },
  { weg: '* /api/app/aktionen/*', grund: 'die Werkzeuge selbst: Live-Anzeige, Karten im Fenster, Ergebnisse der App, letzte Aktionen' },
  { weg: 'GET /api/app/drucker', grund: 'Platzhalter der Aufbau-Ansicht: kein Drucker eingerichtet' },
  { weg: 'GET /api/app/medien/*', grund: 'Bild einer PDF-Seite für die Anzeige im Chat' },
  { weg: 'POST /api/app/education/anhang', grund: 'rohes Hochladen aus der Seite; ein Agent legt Dateien selbst in den Kursordner' },
  { weg: 'GET /api/app/education/*', grund: 'Dateien, Skripte und Seitenbilder für die Ansicht (die Notiz liest kurs_notiz_lesen)' },
  { weg: 'POST /api/app/notizbuecher/anhang', grund: 'rohes Hochladen aus der Seite; Anhänge legt ein Agent mit node werkzeuge/notizbuecher.mjs anhang an' },
  { weg: 'GET /api/app/notizbuecher/*', grund: 'Stand, Anhänge und Seitenbilder für die Ansicht (lesen: notiz_lesen, notizen_suchen)' },
  { weg: 'GET /api/app/stufen/*', grund: '3D-Render: Bilder, Film, Ton und Bogen für die Ansicht (Stand: render_arbeit_lesen)' },
  { befehl: 'werkzeuge/neustart.mjs', grund: 'Werkzeug engine_neustarten (Weg POST /api/app/neustart) tut dasselbe' },
  { befehl: 'werkzeuge/demo.mjs', grund: 'startet eine zweite Engine mit erfundenen Daten für Bilder und läuft bis Strg+C: nur im Terminal' },
  { befehl: 'werkzeuge/lernen.mjs', grund: 'Notiz eines Kurstags: Werkzeug kurs_notiz_schreiben (Weg)' },
  { befehl: 'werkzeuge/notizbuecher.mjs', grund: 'Notizbücher: Werkzeuge notiz_schreiben, notizbuch_neu und die anderen Wege' },
];

const PLATZ = /^\{(\?)?(?:(--?[A-Za-z][\w-]*):)?([A-Za-z_]\w*)(\.\.\.)?\}$/;
const SHELL = /(^|[\\/])(sh|bash|zsh|fish|dash|ksh|csh|tcsh|cmd(\.exe)?|powershell(\.exe)?|pwsh(\.exe)?)$/i;
const AUSFUEHREN = /^(-e|-c|-p|--eval|--print|-r|--require|--import|--loader|-m)$/;
export function befehlPruefen(t, felder = {}) {
  if (!Array.isArray(t) || t.length < 2 || !t.every((x) => typeof x === 'string' && x.length && x.length <= 300 && !x.includes('\0'))) return 'befehl muss eine Liste aus mindestens zwei Texten sein (Programm, Skript, …)';
  if (PLATZ.test(t[0]) || PLATZ.test(t[1]) || /[{}]/.test(t[0] + t[1])) return 'Programm und Skript (die ersten zwei Elemente) müssen fest sein';
  if (SHELL.test(t[0])) return 'kein Shell-Programm: den Befehl als Liste schreiben';
  for (let i = 2; i < t.length; i++) {
    if (!/[{}]/.test(t[i])) continue;
    const m = PLATZ.exec(t[i]); if (!m) return `„${t[i]}“: ein Platzhalter ist ein ganzes Element wie "{feld}", "{?feld}", "{--name:feld}"`;
    if (AUSFUEHREN.test(t[i - 1])) return `kein Platzhalter hinter ${t[i - 1]} (das wäre Code als Eingabe)`;
    if (!Object.hasOwn(felder, m[3])) return `Platzhalter {${m[3]}} ohne Feld in eingabe`;
  }
  return '';
}
export function befehlArgumente(t, args = {}) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {}, aus = [];
  const wert = (feld, v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v !== 'string') throw new Error(`${feld}: nur Text oder Zahl`);
    if (v.startsWith('-')) throw new Error(`${feld}: ein Wert darf nicht mit „-“ beginnen`);
    if (v.includes('\0') || v.length > 8000) throw new Error(`${feld}: Wert zu lang oder mit Nullzeichen`);
    return v;
  };
  for (const x of t) {
    const m = PLATZ.exec(x); if (!m) { aus.push(x); continue; }
    const [, frei, schalter, feld, viele] = m, v = a[feld];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) { if (frei || schalter) continue; throw new Error(`${feld} fehlt`); }
    if (schalter && typeof v === 'boolean') { if (v) aus.push(schalter); continue; }
    for (const w of viele ? [v].flat() : [v]) aus.push(...(schalter ? [schalter, wert(feld, w)] : [wert(feld, w)]));
  }
  return aus;
}
export const befehlSkript = (t) => (Array.isArray(t) ? t : []).slice(1).find((x) => /(^|\/)werkzeuge\/|\.(mjs|js|cjs|py|sh)$/.test(x))?.replace(/^\.\//, '') ?? null;

export function wegMuster(weg) {
  const m = /^(\*|GET|POST|PUT|PATCH|DELETE) (\/\S*)$/.exec(String(weg ?? '').trim()); if (!m) return null;
  return { methode: m[1], teile: m[2].split('/').filter(Boolean) };
}
export function passt(muster, methode, pfad) {
  if (!muster || (muster.methode !== '*' && muster.methode !== methode && !(methode === 'HEAD' && muster.methode === 'GET'))) return false;
  const p = String(pfad).split('?')[0].split('/').filter(Boolean), t = muster.teile;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '*' && i === t.length - 1) return p.length > i;
    if (i >= p.length) return false;
    if (t[i] !== p[i] && !t[i].startsWith(':')) return false;
  }
  return p.length === t.length;
}

export function aktionen(wurzel, { engine: e = null } = {}) {
  let engine = e;
  if (!engine) try { engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')); } catch { engine = {}; }
  const N = anrede(engine.nutzer);
  const bereiche = (Array.isArray(engine.bereiche) ? engine.bereiche : []).filter((x) => x && typeof x.id === 'string').map((x) => ({ id: x.id, name: kurz(x.name ?? x.id, 40) }));
  const fehler = [], alle = [];
  const eintragen = (roh, eigen) => {
    const name = String(roh?.name ?? ''), weg = roh?.weg === undefined ? null : wegMuster(roh.weg), befehl = roh?.befehl === undefined ? null : roh.befehl;
    const grund = !NAME.test(name) ? 'Name nur aus a–z, 0–9 und _, mit einem Buchstaben vorn'
      : alle.some((x) => x.name === name) ? 'Name doppelt'
      : !kurz(roh.beschreibung, 1) ? 'Beschreibung fehlt'
      : roh.weg !== undefined && (!weg || weg.methode === '*' || !WEG.test(String(roh.weg).trim()) || weg.teiles?.includes('*')) ? `weg „${kurz(roh.weg, 80)}“ ist kein Weg wie "POST /api/app/x/:id"`
      : roh.stufe !== undefined && !STUFEN.includes(roh.stufe) ? `stufe nur ${STUFEN.join(' oder ')}`
      : weg && befehl ? 'weg oder befehl, nicht beides'
      : weg && VORBEHALTEN.some((v) => { const m = wegMuster(v), p = '/' + weg.teile.map((t) => (t.startsWith(':') ? 'x' : t)).join('/'); return passt(m, weg.methode, p) || passt(m, weg.methode, p.replace(/\/\*$/, '/x')); }) ? 'dieser Weg gehört nur dem Nutzer im Fenster (Karten, Rechte, Agent-Chat), kein Werkzeug' : '';
    if (grund) { fehler.push(`${name || '(ohne Name)'}: ${grund}`); return; }
    const schema = roh.schema && typeof roh.schema === 'object' ? roh.schema : felder(roh.eingabe && typeof roh.eingabe === 'object' ? roh.eingabe : {});
    const befehlFehler = befehl ? befehlPruefen(befehl, schema.properties ?? {}) : '';
    if (befehlFehler) { fehler.push(`${name}: ${befehlFehler}`); return; }
    const sek = (v, vorgabe) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(Number(v), 7 * 86400) : vorgabe);
    const satzVorlage = typeof roh.satz === 'function' ? null : kurz(roh.satz, 160) || name;
    alle.push({
      name, eigen: !!eigen, beschreibung: kurz(roh.beschreibung, 1500), schema, inputSchema: schema,
      ort: weg ? 'weg' : befehl ? 'befehl' : ['chat', 'lauf'].includes(roh.ort) ? roh.ort : 'seite',
      weg: weg ? String(roh.weg).trim() : null, muster: weg,
      befehl: befehl ? [...befehl] : null, skript: befehl ? befehlSkript(befehl) : null, warten: sek(roh.warten, 50), frist: sek(roh.frist, 1800),
      abfrage: Array.isArray(roh.abfrage) ? roh.abfrage.map(String) : [],
      aendert: roh.aendert === undefined ? (weg ? weg.methode !== 'GET' : !!befehl) : !!roh.aendert,
      stufe: roh.stufe ?? 'harmlos', stufeVon: typeof roh.stufeVon === 'function' ? roh.stufeVon : null,
      bereich: typeof roh.bereich === 'string' ? roh.bereich : null,
      zeigt: roh.zeigt && typeof roh.zeigt === 'object' && typeof roh.zeigt.bereich === 'string' ? { bereich: roh.zeigt.bereich, markiere: typeof roh.zeigt.markiere === 'string' ? roh.zeigt.markiere : null } : null,
      satz: typeof roh.satz === 'function' ? roh.satz : (a) => satzVorlage.replace(/\{(\w+)\}/g, (_, k) => kurz(a[k], 80) || '…'),
      pruefen: typeof roh.pruefen === 'function' ? roh.pruefen : null,
    });
  };
  const eigene = [...(Array.isArray(engine.aktionen?.eigene) ? engine.aktionen.eigene : []), ...(Array.isArray(engine.agent?.werkzeuge) ? engine.agent.werkzeuge : [])];
  const ohne = new Set([...(Array.isArray(engine.aktionen?.ohne) ? engine.aktionen.ohne : []), ...eigene.map((x) => x?.name)].filter((n) => typeof n === 'string'));
  for (const x of eingebaut(N, bereiche)) if (!ohne.has(x.name)) eintragen(x, false);
  if (alle.some((x) => x.ort === 'befehl') || eigene.some((x) => Array.isArray(x?.befehl))) for (const x of [
    { name: 'befehl_stand', ort: 'lauf', aendert: false, eingabe: { lauf: 'Kennung des Laufs (aus dem Ergebnis des Befehls)', '?ab': ['nur Zeilen ab dieser Nummer', 'number'] },
      beschreibung: 'Stand eines Befehls, der noch läuft oder fertig ist: läuft er, Ende, Dauer und die letzten Zeilen seiner Ausgabe.', satz: 'sieht nach, wie weit der Lauf ist' },
    { name: 'befehl_abbrechen', ort: 'lauf', aendert: true, eingabe: { lauf: 'Kennung des Laufs' }, beschreibung: 'Bricht einen laufenden Befehl ab (er und seine Kinder enden).', satz: 'bricht einen Lauf ab' },
    { name: 'befehle_lesen', ort: 'lauf', aendert: false, beschreibung: 'Die Befehle, die gerade laufen oder eben fertig wurden, mit Kennung, Zustand und letzter Zeile.', satz: 'sieht nach, welche Befehle laufen' },
  ]) eintragen(x, false);
  for (const x of eigene) eintragen(x && typeof x === 'object' ? x : {}, true);
  const kein = [...KEIN_WERKZEUG, ...(Array.isArray(engine.aktionen?.keinWerkzeug) ? engine.aktionen.keinWerkzeug : [])].map((k, i) => {
    const nr = `aktionen.keinWerkzeug[${i - KEIN_WERKZEUG.length}]`, g = kurz(k?.grund, 300);
    if (typeof k?.befehl === 'string') {
      const skript = k.befehl.trim().replace(/^\.\//, '');
      if (!skript || /\s/.test(skript) || !g) { fehler.push(`${nr}: ${!g ? 'grund fehlt' : `befehl „${kurz(k.befehl, 80)}“ ist kein Skript wie "werkzeuge/x.mjs"`}`); return null; }
      return { befehl: skript, grund: g };
    }
    const m = wegMuster(k?.weg);
    if (!m || !g) { fehler.push(`${nr}: ${!m ? `weg „${kurz(k?.weg, 80)}“ ist kein Weg wie "POST /api/app/x/*"` : 'grund fehlt'}`); return null; }
    return { weg: String(k.weg).trim(), muster: m, grund: g };
  }).filter(Boolean);
  const angebot = alle.filter((x) => !x.bereich || bereiche.some((b) => b.id === x.bereich));
  const finde = (n) => angebot.find((x) => x.name === n) ?? null;
  const stufeVon = (x, a = {}) => (x.stufe === 'fragt' ? 'fragt' : x.stufeVon ? (x.stufeVon(a) === 'fragt' ? 'fragt' : 'harmlos') : 'harmlos');
  return {
    fehler, alle, kein, angebot, finde, stufeVon,
    liste: () => angebot.map((x) => ({ name: x.name, description: x.beschreibung, inputSchema: x.schema,
      annotations: x.aendert ? { readOnlyHint: false, destructiveHint: x.stufe === 'fragt', openWorldHint: false } : NUR_LESEN })),
    satz: (n, a) => { try { return finde(n)?.satz(a && typeof a === 'object' ? a : {}) ?? n; } catch { return n; } },
    wegVon: (methode, pfad) => alle.find((x) => x.muster && passt(x.muster, methode, pfad)) ?? kein.find((k) => k.muster && passt(k.muster, methode, pfad)) ?? null,
    skriptVon: (skript) => alle.find((x) => x.skript === skript || x.befehl?.includes(skript)) ?? kein.find((k) => k.befehl === skript) ?? null,
  };
}

export function wegAnfrage(x, args = {}) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? { ...args } : {};
  const [methode, pfad0] = x.weg.split(' ');
  const pfad = pfad0.split('/').map((t) => { if (!t.startsWith(':')) return t; const k = t.slice(1), v = a[k]; delete a[k]; return encodeURIComponent(String(v ?? '')); }).join('/');
  const q = new URLSearchParams();
  for (const k of methode === 'GET' ? Object.keys(a) : x.abfrage) if (a[k] !== undefined) { q.set(k, typeof a[k] === 'object' ? JSON.stringify(a[k]) : String(a[k])); delete a[k]; }
  return { methode, pfad: `${pfad}${[...q].length ? `?${q}` : ''}`, koerper: methode === 'GET' ? null : JSON.stringify(a) };
}
