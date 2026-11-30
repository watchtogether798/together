import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

// Lets you "Add to Home Screen" on a phone and open TOGETHER like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TOGETHER ❤️',
    short_name: 'TOGETHER',
    description: 'Movie nights for long-distance couples',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#07060d',
    theme_color: '#07060d',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
