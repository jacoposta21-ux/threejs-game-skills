/* Writes the English key list for translators: npm run i18n:keys */
import { writeFileSync } from 'node:fs';
import { collectKeys } from '../src/i18n/keys';

const keys = collectKeys(new URL('../src', import.meta.url).pathname);
writeFileSync(new URL('../src/i18n/keys.en.json', import.meta.url), JSON.stringify(keys, null, 1) + '\n');
console.log(`${keys.length} keys -> src/i18n/keys.en.json`);
