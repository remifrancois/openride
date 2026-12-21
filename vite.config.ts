/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * Content-Security-Policy for production builds.
 *
 * Injected at build time only — the dev server needs inline scripts for HMR.
 * `connect-src` allow-lists exactly the remote origins the app talks to: OSM
 * tiles, Nominatim geocoding, bicycle routing, optional terrain
 * elevation — and, only when configured, the self-hosted race relay
 * (VITE_RACE_WS_URL). No cloud services: OpenRide Core is local-first.
 */
function buildCsp(env: Record<string, string | undefined>): string {
  const origin = (url: string | undefined): string | null => {
    if (!url) return null;
    try {
      return new URL(url.replace('{z}', '0').replace('{x}', '0').replace('{y}', '0')).origin;
    } catch {
      return null; // invalid URL — omit rather than widen the policy
    }
  };

  const tileOrigin = origin(env.VITE_TILE_URL) ?? 'https://tile.openstreetmap.org';
  const connect = [
    "connect-src 'self'",
    tileOrigin,
    origin(env.VITE_TERRAIN_URL) ?? 'https://s3.amazonaws.com',
    origin(env.VITE_NOMINATIM_URL) ?? 'https://nominatim.openstreetmap.org',
    origin(env.VITE_OSRM_URL) ?? 'https://routing.openstreetmap.de',
    origin(env.VITE_ELEVATION_URL) ?? 'https://api.open-meteo.com',
    origin(env.VITE_BROUTER_URL) ?? 'https://brouter.de',
    origin(env.VITE_OVERPASS_URL) ?? 'https://overpass.openstreetmap.fr',
  ];
  // Allow only the configured relay origin — never a blanket `wss:`.
  const relay = origin(env.VITE_RACE_WS_URL);
  if (relay) connect.push(relay);

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    `img-src 'self' data: blob: ${tileOrigin}`,
    "worker-src 'self' blob:",
    connect.join(' '),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function cspPlugin(csp: string): Plugin {
  return {
    name: 'openride-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), cspPlugin(buildCsp(env))],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5175,
    },
    build: {
      rollupOptions: {
        output: {
          // Split heavyweight vendors so app-code changes don't re-download the map engine.
          manualChunks: {
            maplibre: ['maplibre-gl'],
            react: ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
    test: {
      // Node's native Web Storage can shadow jsdom's per-test origin on Node 26.
      execArgv: process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
        ? ['--no-experimental-webstorage']
        : [],
      globals: true,
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      setupFiles: [],
    },
  };
});
