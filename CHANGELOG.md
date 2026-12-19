# Changelog

## 0.1.0 – 2026-12-19

- Erste öffentliche Open-Source-Fassung unter Apache-2.0.
- Lokale Post- und Dokumentenverarbeitung (PDF, Scan, Foto, Word, Text, EML) mit Apple Vision OCR und lokalem Sprachmodell über OpenAI-kompatible Schnittstelle (`/v1/chat/completions`, z. B. `mlx-lm` oder LM Studio).
- Code-seitige Prüfung aller Beträge, Daten, Fristen und IBAN-Prüfziffern sowie Schutz vor Prompt-Injection in eingehender Post.
- Ordner-Ablage, Akten-Ansicht, FTS5-Volltextsuche, Tabellen (Rechnungen, Belege, Abos, Fristen) mit CSV- und Excel-Export sowie abonnierbarem ICS-Kalender.
- Nur-lesende Quellen (Gmail, iCloud-Mail via IMAP mit macOS-Schlüsselbund, lokaler Ordner-Import, HTTP-Eingang) und lokaler MCP-Server (`werkzeuge/buerohengst-mcp.mjs`).
- Vollständig lokal, keine externen npm-Abhängigkeiten, ohne Cloud.
