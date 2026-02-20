# VeePee Scraper

Extraction automatisée des marques sur veepee.fr via contrôle navigateur Antigravity (Chromium).

## Stack
- **Runtime**: Node.js v22 (Windows) via WSL interop
- **Automation**: Playwright (Chromium)
- **Analyse**: OCR + extraction structurée JSON

## Structure
```
veepee-scraper/
├── screenshots/     # Captures pleine page
├── analysis/        # Résultats JSON + rapports Markdown
├── scrape.js        # Script principal
└── README.md        # Ce fichier (log des extractions)
```

## Log des extractions

| Date | URL | Marques extraites | Screenshot |
|------|-----|-------------------|------------|

| 2026-02-18 | https://www.veepee.fr/gr/home | 34 marques | veepee-2026-02-18T14-18-36.png |
| 2026-02-18 | https://www.veepee.fr/gr/home | 29 marques | veepee-2026-02-18T16-17-18.png |
| 2026-02-18 | https://www.veepee.fr/gr/home | 29 marques | veepee-2026-02-18T16-26-13.png |
| 2026-02-18 | https://www.veepee.fr/gr/home | 29 marques | veepee-2026-02-18T16-27-46.png |
| 2026-02-19 | https://www.veepee.fr/gr/home | 23 marques | veepee-2026-02-19T11-16-56.png |
| 2026-02-19 | https://www.veepee.fr/gr/home | 23 marques | veepee-2026-02-19T11-19-38.png |
