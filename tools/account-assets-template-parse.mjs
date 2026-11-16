import { readFileSync } from 'node:fs';
const file = process.argv[2];
const source = readFileSync(file, 'utf8');
const tags = /<\/?[A-Za-z][^<>]*>/g;
let match;
while ((match = tags.exec(source))) {
  const text = match[0];
  const tagName = text.match(/^<\/?([\w-]+)/)?.[1];
  if (!tagName || text.startsWith('</')) continue;
  const attrs = text.slice(tagName.length + 1).replace(/\/?\s*>$/, '');
  const names = [...attrs.matchAll(/(?:^|\s)([\w-]+)\s*=/g)].map((item) => item[1]);
  if (new Set(names).size !== names.length) throw new Error(`duplicate attribute on <${tagName}> at offset ${match.index}`);
}
console.log('No duplicate attributes in WXML tags.');
