// Every option on the page must have a description, and every description an option.
import { FIELDS, CONFIGS } from '../js/schema.js'; import { TIPS, CHOICES, CFGTIPS, UI } from '../js/tips.js'; import { SIMOPTS, SIMF, SIMUI } from '../js/simopts.js';
const bad = [], keys = new Set(FIELDS.map(f => f.k));
for (const f of FIELDS) { if (!TIPS[f.k]) bad.push(`${f.k} has no description`); if (f.type === 'sel') for (const [v] of f.opts) if (!CHOICES[f.k]?.[v]) bad.push(`${f.k}: ${v} has no description`); }
for (const [k] of CONFIGS) if (!CFGTIPS[k]) bad.push(`layout ${k}`); for (const k of [...Object.keys(TIPS), ...Object.keys(CHOICES)]) if (!keys.has(k)) bad.push(`${k} is not an option`);
for (const f of SIMF) { if (!f.tip) bad.push(`simulator ${f.k} has no description`); for (const q of f.opts || []) if (!q[2]) bad.push(`simulator ${f.k}: ${q[0]} has no description`); }
if (/[\u2013\u2014]/.test(JSON.stringify([TIPS, CHOICES, CFGTIPS, UI, SIMOPTS, SIMUI]))) bad.push('dash'); console.log(bad.length ? 'FAIL ' + bad.join('\n') : `PASS ${keys.size} design options and ${SIMF.length} simulator options described`); process.exitCode = bad.length ? 1 : 0;
