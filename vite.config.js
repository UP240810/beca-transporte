import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Rutas públicas que el secreto del personal no puede pisar
const RESERVADAS = ['admin', 'alumno', 'acceso', 'ayuda', 'faq', 'solicitud', 'recarga', 'camionero', 'recaudacion',
  'transportistas', 'contabilidad', 'personal', 'desarrollo', 'login', 'staff', 'api', 'como-aplicar']

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    const p = String(env.VITE_STAFF_PATH || '').trim().toLowerCase().replace(/^\/+|\/+$/g, '')
    if (!/^[a-z0-9-]{10,}$/.test(p) || RESERVADAS.includes(p)) {
      throw new Error(
        '\n\n[SEGURIDAD] Falta VITE_STAFF_PATH (o es muy corta/obvia).\n' +
        'Es la ruta secreta de los logins del personal. Usa 10+ letras, números o guiones, por ejemplo:\n' +
        '    VITE_STAFF_PATH=equipo-calvillo-x7k2m9\n' +
        'Defínela en Vercel (Settings → Environment Variables) o en .env.production y vuelve a compilar.\n'
      )
    }
  }

  return {
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.js',
        registerType: 'autoUpdate',
        includeAssets: ['icon-192.png', 'icon-512.png', 'logo.png'],
        manifest: {
          name: 'Beca de Transporte Estudiantil · Calvillo',
          short_name: 'Beca Transporte',
          description: 'Sistema Digital de Beca de Transporte Estudiantil — Gobierno Municipal de Calvillo',
          theme_color: '#003366',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        },
        devOptions: {
          // En dev el SW solo se activa si lo pruebas a propósito
          enabled: false,
        },
      }),
    ],
  }
})
