import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const root = process.cwd();
const docsDir = path.join(root, 'docs');
fs.mkdirSync(docsDir, { recursive: true });

// Copy real @anomaorg/arm-bindings WASM binary into docs/
const wasmSrc = path.join(root, 'node_modules', '@anomaorg', 'arm-bindings', 'generated', 'web', 'wasm-bindgen', 'index_bg.wasm');
const wasmDst = path.join(docsDir, 'index_bg.wasm');
fs.copyFileSync(wasmSrc, wasmDst);

// Bundle src/anoma-core.mjs + @anomaorg/anoma-app-sdk into a single browser ESM bundle
await esbuild.build({
  entryPoints: [path.join(root, 'src', 'anoma-core.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  outfile: path.join(docsDir, 'quietslip.bundle.js'),
});

// Rewrite the relative WASM path inside the bundle to './index_bg.wasm' for GitHub Pages
const bundlePath = path.join(docsDir, 'quietslip.bundle.js');
let code = fs.readFileSync(bundlePath, 'utf8');
code = code.replace(/\.\.\/\.\.\/generated\/web\/wasm-bindgen\/index_bg\.wasm/g, './index_bg.wasm');
fs.writeFileSync(bundlePath, code);

console.log('Built docs/quietslip.bundle.js:', fs.statSync(bundlePath).size, 'bytes');
console.log('Copied docs/index_bg.wasm:', fs.statSync(wasmDst).size, 'bytes');
