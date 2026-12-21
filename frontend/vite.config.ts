import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import { execSync } from 'child_process';

const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8'));

// Custom plugin to compile machinaAvatar.ts and copy overlay.html + machina.glb to dist
function copyMachinaAvatar() {
  return {
    name: 'copy-machina-avatar',
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist');
      const libDir = path.resolve(distDir, 'lib');
      const srcLibDir = path.resolve(import.meta.dirname, 'src/lib');
      const srcTaUriDir = path.resolve(import.meta.dirname, 'src-tauri/src');

      // Ensure lib dir exists
      if (!fs.existsSync(libDir)) {
        fs.mkdirSync(libDir, { recursive: true });
      }

      // 1. Compile machinaAvatar.ts -> dist/lib/machinaAvatar.js using esbuild
      const tsFile = path.resolve(srcLibDir, 'machinaAvatar.ts');
      const jsFile = path.resolve(libDir, 'machinaAvatar.js');
      if (fs.existsSync(tsFile)) {
        try {
          execSync(`npx esbuild "${tsFile}" --bundle --platform=browser --format=esm --outfile="${jsFile}"`, {
            stdio: 'inherit',
            cwd: import.meta.dirname,
          });
        } catch (e) {
          console.warn('[copy-machina-avatar] esbuild failed:', e);
        }
      }

      // 2. Copy overlay.html to dist/overlay.html
      const overlaySrc = path.resolve(srcTaUriDir, 'overlay.html');
      const overlayDest = path.resolve(distDir, 'overlay.html');
      if (fs.existsSync(overlaySrc)) {
        fs.copyFileSync(overlaySrc, overlayDest);
      }

      // 3. Ensure machina.glb is in dist (vite copies public/ automatically, but double-check)
      const glbSrc = path.resolve(import.meta.dirname, 'public/machina.glb');
      const glbDest = path.resolve(distDir, 'machina.glb');
      if (fs.existsSync(glbSrc) && !fs.existsSync(glbDest)) {
        fs.copyFileSync(glbSrc, glbDest);
      }
    },
  };
}

// VITE_SUPABASE_ANON_KEY is intentionally NOT required here: a missing key
// disables the savings leaderboard at runtime (see src/lib/supabase.ts) rather
// than failing the build, so the package/app stays publishable without it.
// jarvis gui sets the proxy target without exposing an absolute API URL to the
// browser, so requests stay on Vite's origin even on a custom frontend port.
const apiTarget = process.env.OPENJARVIS_VITE_PROXY_TARGET
  || process.env.VITE_API_URL
  || 'http://localhost:8000';

export default defineConfig({
  define: {
    APP_VERSION: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    copyMachinaAvatar(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'OpenJarvis',
        short_name: 'Jarvis',
        description: 'On-device AI assistant',
        theme_color: '#161618',
        background_color: '#161618',
        display: 'standalone',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        navigateFallbackDenylist: [/^\/v1\//, /^\/health/, /^\/api\//],
      },
    }),
  ],
  build: {
    outDir: '../src/openjarvis/server/static',
    emptyOutDir: true,
    // Preserve the Vite 6 browser baseline for existing desktop webviews.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom)[\\/]/ },
            {
              name: 'markdown',
              test: /node_modules[\\/](react-markdown|rehype-highlight|remark-gfm)[\\/]/,
            },
            { name: 'charts', test: /node_modules[\\/]recharts[\\/]/ },
            { name: 'router', test: /node_modules[\\/]react-router[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // ws: true is required for the /v1/agents/events WebSocket. Without it
      // Vite proxies the HTTP request but not the upgrade, so the socket never
      // opens — no error, no close event, just silence — and every live agent
      // view sits empty in dev while working in a production build.
      '/v1': {
        target: 'http://localhost:5701',
        changeOrigin: true,
        ws: true,
      },
      '/health': 'http://localhost:5701',
      '/api': 'http://localhost:5701',
    },
  },
});
