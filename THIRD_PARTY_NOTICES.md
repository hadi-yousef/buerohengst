# Third-party notices

Bürohengst contains the following parts written by others. They are included unchanged unless noted.

| Part | Where | Version | License | Source |
|---|---|---|---|---|
| three.js | `three/` (build and selected examples) | r180 | MIT, Copyright 2010-2025 Three.js Authors | https://threejs.org, https://github.com/mrdoob/three.js |
| Lucide icons | `public/symbole.js` (SVG paths) | – | ISC (Lucide Contributors; parts derived from Feather, MIT) | https://lucide.dev |

`public/studio-licht.hdr` is a procedurally generated neutral softbox studio environment map (Radiance RGBE, 256 × 128) created directly for this project and licensed under Apache-2.0.

Not shipped, optionally used when present on the computer: a local OpenAI-compatible language model (such as Gemma 4 12B through `mlx-lm` or LM Studio), Poppler `pdftotext` (called as a separate program), and macOS `textutil` and Apple Vision. They are not part of this repository.

Standalone packages built from this repository may bundle:

| Part | Where | License | Source |
|---|---|---|---|
| Node.js | Mac app `Contents/Resources/node/`, Windows `node\node.exe` | MIT | https://nodejs.org |
| Microsoft WebView2 SDK | Windows package (`Microsoft.Web.WebView2.*.dll`, `WebView2Loader.dll`) | Microsoft license | https://www.nuget.org/packages/Microsoft.Web.WebView2 |
| Inno Setup | Builds the Windows installer, not shipped inside the app | Inno Setup License | https://jrsoftware.org/isinfo.php |
