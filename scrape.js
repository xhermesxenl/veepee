/**
 * VeePee Scraper - Extraction des marques via Playwright
 * Contrôle navigateur Chromium (Antigravity-compatible)
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const TARGET_URL = 'https://www.veepee.fr/gr/home';
const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
const ANALYSIS_DIR = path.join(__dirname, 'analysis');

async function scrapeBrands() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  console.log(`[${timestamp}] Démarrage du scraping VeePee...`);

  const browser = await chromium.launch({
    headless: false, // visible pour debug
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
    ]
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  });

  const page = await context.newPage();

  try {
    console.log(`Navigation vers ${TARGET_URL}...`);
    await page.goto(TARGET_URL, {
      waitUntil: 'networkidle',
      timeout: 30000
    });

    // Attente du chargement des ventes
    await page.waitForTimeout(3000);

    // Accepter les cookies si présents
    try {
      const cookieBtn = page.locator('button:has-text("Accepter"), button:has-text("Accept"), [id*="accept"], [class*="accept"]').first();
      if (await cookieBtn.isVisible({ timeout: 3000 })) {
        await cookieBtn.click();
        console.log('Cookies acceptés');
        await page.waitForTimeout(1500);
      }
    } catch (e) {
      console.log('Pas de bannière cookies détectée');
    }

    // Scroll pour charger toutes les ventes (lazy loading)
    console.log('Scroll pour charger toutes les ventes...');
    await autoScroll(page);

    // Screenshot pleine page
    const screenshotPath = path.join(SCREENSHOTS_DIR, `veepee-${timestamp}.png`);
    await page.screenshot({
      path: screenshotPath,
      fullPage: true
    });
    console.log(`Screenshot sauvegardé: ${screenshotPath}`);

    // Extraction des marques via DOM
    console.log('Extraction des marques depuis le DOM...');
    const brands = await extractBrands(page);

    console.log(`\n${brands.length} ventes extraites:`);
    brands.forEach((b, i) => {
      const extra = [b.discount, b.endDate].filter(Boolean).join(' | ');
      console.log(`  ${i + 1}. [${b.categorie}] ${b.brand}${extra ? '  →  ' + extra : ''}`);
    });;

    // Sauvegarde JSON
    const jsonPath = path.join(ANALYSIS_DIR, `marques-${timestamp}.json`);
    const result = {
      timestamp: new Date().toISOString(),
      url: TARGET_URL,
      total: brands.length,
      screenshot: screenshotPath,
      brands: brands
    };
    fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2), 'utf8');
    console.log(`\nJSON sauvegardé: ${jsonPath}`);

    // Rapport Markdown
    const reportPath = path.join(ANALYSIS_DIR, `rapport-${timestamp}.md`);
    const report = generateReport(result, timestamp);
    fs.writeFileSync(reportPath, report, 'utf8');
    console.log(`Rapport Markdown: ${reportPath}`);

    // Mise à jour README.md
    updateReadme(brands.length, timestamp, screenshotPath);

    return result;

  } finally {
    await browser.close();
  }
}

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 500;
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (totalHeight >= document.body.scrollHeight - window.innerHeight) {
          clearInterval(timer);
          window.scrollTo(0, 0);
          resolve();
        }
      }, 200);
    });
  });
  await page.waitForTimeout(1000);
}

async function extractBrands(page) {
  return await page.evaluate(() => {

    // Mapping sector IDs VeePee → catégories (découverts par exploration DOM)
    const SECTORS = {
      1000: 'Maison & Cuisine',
      1002: 'Bijoux & Luxe',
      1003: 'Bijoux & Montres',
      1004: 'Beauté & Santé',
      1009: 'Alimentaire & Gastronomie',
      1013: 'Sport & Loisirs',
      1014: 'Maison & Décoration',
      1015: 'Mode',
      1016: 'Beauté & Santé',
      1018: 'Mode & Accessoires',
      1022: 'Mode Enfant',
      1023: 'Mode',
      1026: 'Tech & Électroménager',
      1029: 'Flash Sale',
      1034: 'Gastronomie & Terroir',
      1035: 'Voyage & Séjours',
      1037: 'Sport & Fitness',
      1038: 'Mode Outdoor',
      1051: 'Spectacles & Loisirs',
    };

    // Normalise une chaîne pour comparaison : minuscules, sans accents, sans non-alpha
    function normalize(str) {
      return (str || '').toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    }

    // Extrait la clé de marque depuis le code opération
    // Ex: "ETAM179" → "etam", "OD_IROBOT271" → "irobot", "VPV_ODM_65" → "vpv"
    function codeToKey(opCode) {
      return normalize(
        opCode
          .replace(/^(VPV_|OD_|TH_|WMF_)/i, (m) => m) // garder le préfixe pour détection VPV
          .replace(/\d+$/, '')
          .replace(/_/g, '')
      );
    }

    // Extrait le nom de marque depuis l'alt text, guidé par le code opération
    function extractBrandName(altText, opCode) {
      const alt = (altText || '').trim();
      if (!alt) return '';

      const altNorm = normalize(alt);

      // Étape 1 : faire correspondre le code opération dans l'alt text
      const rawCode = opCode
        .replace(/^(OD_|TH_|WMF_)/i, '')  // retirer préfixes connus (sauf VPV_)
        .replace(/\d+$/, '')
        .replace(/_/g, '');
      const codeNorm = normalize(rawCode);

      if (codeNorm.length >= 3 && altNorm.startsWith(codeNorm)) {
        // Compter les chars originaux correspondant à codeNorm.length chars normalisés
        let normCount = 0;
        let origCount = 0;
        while (normCount < codeNorm.length && origCount < alt.length) {
          if (/[a-zA-ZÀ-ÿ0-9]/.test(alt[origCount])) normCount++;
          origCount++;
        }
        // Étendre jusqu'à la fin du mot courant (ne pas couper en plein milieu)
        while (origCount < alt.length && /[a-zA-ZÀ-ÿ0-9®™]/.test(alt[origCount])) origCount++;
        const candidate = alt.slice(0, origCount).trim();
        if (candidate.length > 1) return candidate;
      }

      // Étape 2 : séparateurs fiables (vérifiés avant les triggers pour éviter les faux positifs)
      if (alt.includes(' | ')) return alt.split(' | ')[0].trim();
      if (alt.includes(' - ')) return alt.split(' - ')[0].trim();

      // Étape 3 : heuristique — trouver le début de la description via mots déclencheurs
      // Note : le pattern capture \s+ avant le mot déclencheur → on coupe à m.index (le \s)
      const TRIGGERS = [
        // Articles définis / indéfinis
        /\s+(La |Le |Les |Des |Un |Une |L'|D')/,
        // "La plus" (description superlative)
        /\s+La plus\s/,
        // Catégories produits courantes comme début de description
        /\s+(Prêt-à-porter|Vêtements?|Sacs?|Chaussures?|Bijoux|Machines?|Produits?|Représentations?|Colombe|Culottes?|Baby-foot|Billards?|Domaines?|Panettone|Vins?\s|Voir\s|Adulte\s|Femme,|Homme,|Accessoires?)/,
      ];
      for (const re of TRIGGERS) {
        const m = alt.match(re);
        if (m && m.index > 2) return alt.slice(0, m.index).trim();
      }

      // Étape 4 : virgule
      if (alt.includes(',')) return alt.split(',')[0].trim();

      return alt;
    }

    const results = [];

    document.querySelectorAll('article[data-testid="sale-banner"]').forEach((article, idx) => {
      const opCode   = article.getAttribute('data-operation-code') || '';
      const sectorId = parseInt(article.getAttribute('data-sale-sector-id')) || 0;
      const typeId   = parseInt(article.getAttribute('data-type-id')) || 0;
      const opId     = article.getAttribute('data-operation-id') || '';

      const img    = article.querySelector('img[alt]');
      const altRaw = img ? (img.getAttribute('alt') || '') : '';

      // Détecter les offres internes VeePee (codes VPV_*) → pas des marques
      const isVpvInternal = opCode.startsWith('VPV_');
      // typeId=6 = flash sale (Happy Hours)
      const isFlashSale   = typeId === 6;
      // codes TH_ = collections multi-marques (thématiques)
      const isCollection  = opCode.startsWith('TH_');

      // Chercher réduction dans le texte de la carte
      const cardText = article.textContent || '';
      const discountMatch = cardText.match(/-\s*(\d+)\s*%/);
      const discount = discountMatch ? `-${discountMatch[1]}%` : null;

      // Chercher date de fin
      const endDateMatch = cardText.match(/Jusqu.au\s+\w+\s+\d+\s+\w+\s+\d{4}/i);

      const category = SECTORS[sectorId] || 'Autre';
      const brand    = extractBrandName(altRaw, opCode);
      const description = altRaw && brand && altRaw !== brand
        ? altRaw.slice(brand.length).replace(/^[\s,\-|.]+/, '').trim()
        : null;

      // Position sur la page (haut / milieu / bas) → calculée après
      results.push({
        brand: brand || opCode,
        description: description || null,
        categorie: category,
        discount,
        endDate: endDateMatch ? endDateMatch[0].trim() : null,
        type: isFlashSale ? 'flash-sale' : isVpvInternal ? 'promo-interne' : isCollection ? 'collection' : 'vente',
        operationCode: opCode,
        sectorId,
        position: idx < 10 ? 'top' : idx < 20 ? 'middle' : 'bottom',
      });
    });

    return results;
  });
}

function generateReport(result, timestamp) {
  const date = new Date(result.timestamp).toLocaleString('fr-FR');
  // Grouper par catégorie
  const byCategory = {};
  result.brands.forEach(b => {
    if (!byCategory[b.categorie]) byCategory[b.categorie] = [];
    byCategory[b.categorie].push(b);
  });
  const brandList = Object.entries(byCategory)
    .map(([cat, items]) => {
      const lines = items.map(b => {
        const meta = [
          b.discount,
          b.endDate,
          b.type !== 'vente' ? `_${b.type}_` : null,
        ].filter(Boolean).join(' · ');
        return `  - **${b.brand}**${meta ? `  \`${meta}\`` : ''}${b.description ? ` — ${b.description}` : ''}`;
      }).join('\n');
      return `### ${cat}\n${lines}`;
    })
    .join('\n\n');

  return `# Rapport d'extraction VeePee
**Date**: ${date}
**URL**: ${result.url}
**Total marques**: ${result.total}
**Screenshot**: \`${path.basename(result.screenshot)}\`

## Marques détectées (${result.total}) — par catégorie

${brandList || '_Aucune marque extraite_'}

---
_Généré automatiquement par veepee-scraper_
`;
}

function updateReadme(count, timestamp, screenshotPath) {
  const readmePath = path.join(__dirname, 'README.md');
  const date = timestamp.slice(0, 10);
  const row = `| ${date} | ${TARGET_URL} | ${count} marques | ${path.basename(screenshotPath)} |`;

  let content = fs.readFileSync(readmePath, 'utf8');
  content += `\n${row}`;
  fs.writeFileSync(readmePath, content, 'utf8');
}

// Point d'entrée
scrapeBrands()
  .then(result => {
    console.log(`\n✓ Terminé: ${result.total} marques extraites`);
    console.log(`  JSON: analysis/marques-*.json`);
    console.log(`  Screenshot: screenshots/veepee-*.png`);
    process.exit(0);
  })
  .catch(err => {
    console.error('Erreur:', err.message);
    process.exit(1);
  });
