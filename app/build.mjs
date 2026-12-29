// Bundles each interface into ONE self-contained HTML file: dist/mobile.html and dist/desktop.html.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
for (const name of ['mobile', 'desktop']) {
  const dir = `ui-${name}`;
  const out = await build({ entryPoints: [`${dir}/main.js`], bundle: true, format: 'iife', write: false, target: ['safari17', 'chrome120'], charset: 'utf8' });
  const js = out.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1');
  const css = await readFile(`${dir}/style.css`, 'utf8');
  const html = (await readFile(`${dir}/index.html`, 'utf8'))
    .replace('<!--CSS-->', () => `<style>\n${css}</style>`)
    .replace('<!--JS-->', () => `<script>\n${js}</script>`);
  await writeFile(`dist/${name}.html`, html);
  console.log(`dist/${name}.html ${(html.length / 1024).toFixed(0)} KB`);
}
