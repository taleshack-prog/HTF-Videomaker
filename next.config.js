/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Garante que o binário estático do FFmpeg seja incluído no bundle
    // da função serverless do webhook (onde fazemos o mux do áudio).
    outputFileTracingIncludes: {
      '/api/webhook/seedance': ['./node_modules/ffmpeg-static/**'],
    },
    // Evita que o Next tente empacotar o binário do ffmpeg-static.
    serverComponentsExternalPackages: ['ffmpeg-static'],
  },
};

module.exports = nextConfig;
