// Collects everything the app bundles into ios/Generated. Run after `npm run build`.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { autoplayScript, cookieScript } from '../pages/index.js';

const at = (path) => new URL(path, import.meta.url);
const icon = JSON.parse(await readFile(at('../assets/AppIcon.appiconset/Contents.json'), 'utf8'));
if (!icon.images?.some((image) => image.filename)) throw new Error('AppIcon.appiconset names no image');
const page = await readFile(at('../dist/mobile.html'), 'utf8');
if (page.includes('<!--JS-->')) throw new Error('dist/mobile.html was not built');

await rm(at('Generated'), { recursive: true, force: true });
await mkdir(at('Generated/Assets.xcassets'), { recursive: true });
await writeFile(at('Generated/mobile.html'), page);
await writeFile(at('Generated/autoplay.js'), autoplayScript());
await writeFile(at('Generated/cookies.js'), cookieScript());
await writeFile(at('Generated/Assets.xcassets/Contents.json'), JSON.stringify({ info: { author: 'xcode', version: 1 } }));
await cp(at('../assets/AppIcon.appiconset'), at('Generated/Assets.xcassets/AppIcon.appiconset'), { recursive: true });
console.log('ios/Generated is ready');
