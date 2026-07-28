# HTF VideoMaker

Gerador de vídeos com IA usando **Seedance 2.0** (via [fal.ai](https://fal.ai)), com
suporte a **texto → vídeo**, **imagem → vídeo**, **upload de áudio próprio**,
histórico e exclusão. Arquitetura serverless (Vercel + Neon + Cloudflare R2 +
webhook).

## Stack

- **Next.js 14** (App Router, TypeScript)
- **Prisma** + **Neon** (PostgreSQL serverless)
- **Cloudflare R2** (armazenamento dos vídeos/imagens/áudios, S3-compatível)
- **fal.ai — Seedance 2.0 Fast** (geração de vídeo)
- **FFmpeg** (`ffmpeg-static`) para o mux do áudio no webhook
- Deploy: **Vercel** (Hobby funciona)

## Como funciona

```
Browser → POST /api/generate
              ├─ cria registro no Neon (status: pending)
              └─ submete na fila da fal.ai (queue.fal.run) com ?fal_webhook=...
                                      │  (30–60s)
                                      ↓
        POST /api/webhook/seedance ← fal.ai (status: "OK", payload.video.url)
              ├─ baixa o MP4 gerado
              ├─ se houver áudio do usuário → mux com FFmpeg (substitui o áudio)
              ├─ upload para o Cloudflare R2
              └─ atualiza o Neon (status: completed)

Browser ← polling GET /api/status/[id] ← Neon
```

O processamento pesado do webhook roda com `waitUntil`, então respondemos 200
para a fal.ai em <15s e continuamos o download/mux/upload em background.

### Sobre o áudio

O Seedance 2.0 gera áudio nativo, mas **só aceita áudio como entrada no endpoint
`reference-to-video`** (e exige uma imagem/vídeo de referência junto). Para
permitir "colocar minha trilha em qualquer vídeo", o áudio enviado pelo usuário
é **combinado ao vídeo final com FFmpeg no webhook**:

- o vídeo é copiado sem reencodar (`-c:v copy`);
- o áudio do usuário é reencodado para AAC e **substitui** o áudio nativo;
- `apad` + `-shortest` garantem que o resultado tenha exatamente a duração do
  vídeo (áudio curto → silêncio no fim; áudio longo → cortado). O vídeo nunca é
  cortado.
- se o mux falhar por qualquer motivo, o vídeo original (com áudio nativo) é
  salvo mesmo assim (degradação graciosa).

## Variáveis de ambiente

Copie `.env.example` para `.env.local` e preencha:

| Variável | De onde vem |
| --- | --- |
| `DATABASE_URL` | Neon → Connection Details (use a string com `-pooler`) |
| `FAL_KEY` | fal.ai → Dashboard → API Keys |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY` / `R2_SECRET_KEY` / `R2_BUCKET` | Cloudflare → R2 → API Tokens |
| `R2_PUBLIC_URL` | domínio público do bucket R2 (opcional; sem ele, gera signed URLs) |
| `NEXT_PUBLIC_APP_URL` | **domínio de produção estável** (obrigatório p/ o webhook) |
| `FAL_WEBHOOK_SECRET` | (opcional) segredo p/ proteger o webhook |

> ⚠️ O webhook da fal.ai precisa acessar `NEXT_PUBLIC_APP_URL` publicamente. Se
> o **Vercel Deployment Protection** estiver ligado, use o domínio de produção
> (que fica liberado) e não a URL de preview.

## Rodando localmente

```bash
npm install
cp .env.example .env.local   # preencha as variáveis

# cria as tabelas no banco (Neon)
npx prisma migrate deploy    # aplica a migration incluída
# (ou, para começar do zero:  npx prisma db push)

npm run dev
```

> Webhooks locais: `localhost` não é acessível pela fal.ai. Para testar o fluxo
> completo em dev, exponha a porta com um túnel (ex.: `cloudflared tunnel` ou
> `ngrok`) e aponte `NEXT_PUBLIC_APP_URL` para a URL pública do túnel.

## Deploy na Vercel

1. Conecte o repositório GitHub na Vercel.
2. Adicione todas as env vars (Settings → Environment Variables).
3. Deploy. O `build` roda `prisma generate && next build` automaticamente.
4. Aplique a migration no banco de produção uma vez:
   ```bash
   npx prisma migrate deploy   # localmente, apontando DATABASE_URL para produção
   ```
   ou configure um **Post-Deploy Hook** rodando `npx prisma migrate deploy`.

O `vercel.json` já configura `maxDuration` de 60s para o webhook (download + mux
+ upload) e inclui o binário do FFmpeg no bundle da função via
`outputFileTracingIncludes` (em `next.config.js`).

## Estrutura

```
app/
  layout.tsx
  page.tsx                     # UI (prompt, imagem, ÁUDIO, histórico, delete)
  globals.css
  api/
    generate/route.ts          # POST — submete na fal.ai com webhook
    webhook/seedance/route.ts  # POST — callback: baixa, faz mux do áudio, salva
    status/[id]/route.ts       # GET  — polling
    history/route.ts           # GET  — últimos 20 vídeos
    delete/[id]/route.ts       # DELETE — remove do R2 e do banco
    upload/route.ts            # POST — upload de imagem OU áudio para o R2
lib/
  prisma.ts                    # singleton do PrismaClient
  seedance.ts                  # client da Seedance 2.0 (fila + webhook)
  r2.ts                        # upload/download/delete no Cloudflare R2
  mux.ts                       # mux de áudio no vídeo (FFmpeg)
  base-url.ts                  # resolve a URL pública p/ o webhook
prisma/
  schema.prisma
  migrations/0001_init/        # migration inicial pronta
```

## Correções em relação ao rascunho original

- **Endpoint da fal.ai**: usa a fila `queue.fal.run/<modelo>?fal_webhook=...`
  (assíncrono, obrigatório p/ webhook) no lugar do `fal.run` síncrono com
  `webhook_url` no corpo.
- **Formato do webhook**: trata `status: "OK"` e `payload.video.url` (o formato
  real da fal.ai), não `status: "COMPLETED"` / `video.url`.
- **Schema do Seedance 2.0**: `duration` como string, envia `resolution`,
  `generate_audio`; removido `negative_prompt` (não existe no modelo atual).
- **Idempotência** no webhook (a fal.ai reenvia em caso de falha).
- **`lib/prisma.ts`** (singleton) que faltava.
- Removida a dependência `uuid` em favor de `crypto.randomUUID()`.
- **Novo**: upload de áudio + mux no vídeo final.
