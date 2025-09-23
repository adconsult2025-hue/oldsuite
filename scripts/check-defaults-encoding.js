#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const repoRoot = path.join(__dirname, '..');
const modelsPath = path.join(repoRoot, 'data', 'models', 'contracts', 'models.json');

const rawFile = fs.readFileSync(modelsPath);
let hasErrors = false;

if (rawFile.length >= 3 && rawFile[0] === 0xef && rawFile[1] === 0xbb && rawFile[2] === 0xbf) {
  console.error(`[encoding-check] ${path.relative(repoRoot, modelsPath)} contains a UTF-8 BOM.`);
  hasErrors = true;
}

const jsonText = rawFile.toString('utf8');
let parsed;
try {
  parsed = JSON.parse(jsonText);
} catch (error) {
  console.error(`[encoding-check] Unable to parse ${path.relative(repoRoot, modelsPath)} as JSON:`, error.message);
  process.exit(1);
}

const suspiciousPatterns = [
  {
    pattern: /Ã[\u0080-\u00bf]/g,
    description: 'mojibake sequence starting with "Ã"',
  },
  {
    pattern: /Â[\u0080-\u00bf]/g,
    description: 'mojibake sequence starting with "Â"',
  },
  {
    pattern: /â[\u0080-\u00bf\u2010-\u2030]/g,
    description: 'mojibake sequence starting with "â"',
  },
  {
    pattern: /\u008f/g,
    description: 'control character U+008F',
  },
  {
    pattern: /�/g,
    description: 'replacement character "�"',
  },
];

function checkString(value, context) {
  suspiciousPatterns.forEach(({ pattern, description }) => {
    pattern.lastIndex = 0;
    const matches = [];
    let match;
    while ((match = pattern.exec(value)) !== null) {
      const start = Math.max(0, match.index - 10);
      const end = Math.min(value.length, match.index + 10);
      const snippet = value.slice(start, end);
      matches.push({ match: match[0], snippet });
    }
    if (matches.length > 0) {
      matches.forEach(({ match: found, snippet }) => {
        console.error(
          `[encoding-check] Suspicious sequence ${JSON.stringify(found)} (${description}) found in ${context}: ${JSON.stringify(snippet)}`,
        );
      });
      hasErrors = true;
    }
  });
}

if (Array.isArray(parsed.models)) {
  parsed.models.forEach((model, modelIndex) => {
    if (!model || typeof model !== 'object') {
      return;
    }
    const mapping = model.mapping;
    if (!mapping || typeof mapping !== 'object') {
      return;
    }
    Object.entries(mapping).forEach(([fieldKey, fieldConfig]) => {
      if (!fieldConfig || typeof fieldConfig !== 'object') {
        return;
      }
      if (Object.prototype.hasOwnProperty.call(fieldConfig, 'default') && typeof fieldConfig.default === 'string') {
        const context = `models[${modelIndex}].mapping.${fieldKey}.default`;
        checkString(fieldConfig.default, context);
      }
    });
  });
}

if (!hasErrors) {
  console.log('[encoding-check] No suspicious sequences detected in mapping defaults.');
}

process.exit(hasErrors ? 1 : 0);
