import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';
import postcssCascadeLayers from '@csstools/postcss-cascade-layers';
import postcssColorMixFunction from '@csstools/postcss-color-mix-function';
import postcssOklabFunction from '@csstools/postcss-oklab-function';
import { defineConfig, type Plugin } from 'vite';

/**
 * Downlevels Tailwind v4 CSS (cascade @layer, oklch/oklab colors, color-mix,
 * and modern viewport units) so older Android WebViews (Chrome 75–110) render
 * every background fill, button contrast, border, and shadow faithfully.
 */
function androidWebViewCssCompatPlugin(): Plugin {
  const processor = postcss([
    postcssCascadeLayers(),
    postcssColorMixFunction({ preserve: false }),
    postcssOklabFunction({ preserve: false }),
  ]);

  const downlevelCss = async (css: string, id = 'style.css'): Promise<string> => {
    const result = await processor.process(css, { from: id, to: id });
    return result.css
      // Fallback 100vh before 100dvh for WebViews < Chrome 108
      .replace(/height:\s*100dvh\b/g, 'height:100vh;height:100dvh')
      .replace(/min-height:\s*100dvh\b/g, 'min-height:100vh;min-height:100dvh')
      // Ensure --tw-border-style always defaults to solid even if @property is unsupported
      .replace(/border-style:\s*var\(--tw-border-style\)/g, 'border-style:var(--tw-border-style,solid)');
  };

  const isCssRequest = (id: string): boolean => {
    const cleanId = id.split('?')[0];
    if (!cleanId.endsWith('.css')) return false;
    if (/[?&](?:raw|url|worker|sharedworker|commonjs-proxy)\b/.test(id)) return false;
    return true;
  };

  return {
    name: 'aethernet-webview-css-compat',
    async transform(code, id) {
      if (!isCssRequest(id)) {
        return null;
      }
      // Never feed already-JS-wrapped Vite modules (e.g. updateStyle) into PostCSS
      if (/^\s*(?:import|export)\s/.test(code) || code.includes('__vite__updateStyle')) {
        return null;
      }
      const out = await downlevelCss(code, id);
      return { code: out, map: null };
    },
    async generateBundle(_options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (fileName.endsWith('.css') && chunk.type === 'asset' && typeof chunk.source === 'string') {
          chunk.source = await downlevelCss(chunk.source, fileName);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      androidWebViewCssCompatPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      target: ['es2020', 'chrome80', 'safari13'],
      cssTarget: ['chrome80', 'safari13'],
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
