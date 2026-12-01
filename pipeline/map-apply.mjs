// Applies a content map (pointers into the harvest) and writes the kit's content file. The rules of the map
// format are in pipeline/lib/map.mjs. pipeline/fixtures/<site>-map.json holds reviewed maps (references and
// tests); pipeline/content-ai.mjs writes out/build/map.json in the same format.
// Usage: node pipeline/map-apply.mjs --blocks          writes out/build/blocks.txt (numbered harvest)
//        node pipeline/map-apply.mjs <map.json>        writes out/build/content.json
import fs from 'node:fs';
import { applyMap, blocksText } from './lib/map.mjs';

const H = JSON.parse(fs.readFileSync('out/build/site/site.json', 'utf8'));
if (process.argv[2] === '--blocks') {
  fs.writeFileSync('out/build/blocks.txt', blocksText(H));
  console.log(`out/build/blocks.txt: ${H.pages.length} pages`);
  process.exit(0);
}
const T = JSON.parse(fs.readFileSync('out/build/target.json', 'utf8'));
const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { site, unused, usedPhotos, allPhotos, dropped, pageNotes } = applyMap(H, T, M);
if (dropped.length) console.log(`Dropped empty sections: ${dropped.join('; ')}`);
console.log(`Pages (${site.pages.length}, as on their site): ${site.pages.map(p => `${p.path} (${p.kind})`).join(", ")}${pageNotes.length ? `; ${pageNotes.join("; ")}` : ""}`);
fs.writeFileSync('out/build/content.json', JSON.stringify(site, null, 1));
const words = JSON.stringify(site).split(/\s+/).length;
console.log(`Content: ${usedPhotos}/${allPhotos} photos, ${['servicePages', 'process', 'clients', 'team', 'news', 'gallery', 'aboutPage', 'products', 'serviceDetails', 'careers', 'blog', 'video'].filter(k => site[k]).join(', ')}, ~${words} words; ${unused.length} longer text blocks not used`);
