/**
 * Resolve a URL pública base da aplicação, usada para montar o callback
 * do webhook da fal.ai.
 *
 * Ordem de preferência:
 *  1. NEXT_PUBLIC_APP_URL — domínio estável definido manualmente (recomendado).
 *  2. VERCEL_PROJECT_PRODUCTION_URL — domínio de produção estável da Vercel.
 *  3. VERCEL_URL — URL do deployment (pode estar protegida; menos confiável).
 *
 * IMPORTANTE: o webhook da fal.ai precisa acessar essa URL publicamente,
 * sem autenticação. Se o Vercel Deployment Protection estiver ligado,
 * use um domínio de produção liberado.
 */
export function getBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'http://localhost:3000';
}
