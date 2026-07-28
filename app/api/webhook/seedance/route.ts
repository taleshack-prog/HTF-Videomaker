import { NextRequest, NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { prisma } from '@/lib/prisma';
import {
  uploadToR2,
  downloadAndStoreVideo,
  fetchToBuffer,
} from '@/lib/r2';
import { muxAudioIntoVideo } from '@/lib/mux';
import { randomUUID } from 'crypto';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Webhook chamado pela fal.ai quando o vídeo fica pronto.
 *
 * Formato real do payload da fal.ai (confirmado na doc oficial):
 *   { request_id, gateway_request_id, status: "OK" | "ERROR",
 *     payload: { video: { url }, ... }, error?, payload_error? }
 *
 * Estratégia: respondemos 200 rapidamente (a fal.ai tem timeout de 15s e
 * reenvia em caso de falha) e processamos o download/mux/upload em background
 * com waitUntil, dentro da mesma invocação.
 */
export async function POST(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const videoId = searchParams.get('id');

  if (!videoId) {
    return NextResponse.json({ error: 'Missing video id' }, { status: 400 });
  }

  // Guarda opcional: se FAL_WEBHOOK_SECRET estiver definido, exige o mesmo
  // valor no query param `secret` (que adicionamos ao registrar o webhook).
  const expectedSecret = process.env.FAL_WEBHOOK_SECRET;
  if (expectedSecret && searchParams.get('secret') !== expectedSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  // Processa em background e devolve 200 imediatamente (a fal.ai tem timeout
  // de 15s). Em ambientes sem suporte a waitUntil (ex.: `next dev`), faz
  // fallback para await direto.
  try {
    waitUntil(processWebhook(videoId, body));
  } catch {
    await processWebhook(videoId, body);
  }

  return NextResponse.json({ ok: true });
}

async function processWebhook(videoId: string, body: any): Promise<void> {
  try {
    // Idempotência: a fal.ai pode reenviar o mesmo webhook.
    const existing = await prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true, status: true, audioUrl: true, prompt: true },
    });

    if (!existing) {
      console.warn('Webhook para vídeo inexistente:', videoId);
      return;
    }
    if (existing.status === 'completed') {
      // Já processado — ignora reenvio.
      return;
    }

    // Falha reportada pela fal.ai
    if (body?.status !== 'OK') {
      const errMsg =
        typeof body?.error === 'string'
          ? body.error
          : body?.payload_error ?? `Status inesperado: ${body?.status}`;
      await prisma.video.update({
        where: { id: videoId },
        data: { status: 'failed', error: errMsg },
      });
      return;
    }

    const videoUrl: string | undefined = body?.payload?.video?.url;
    if (!videoUrl) {
      await prisma.video.update({
        where: { id: videoId },
        data: { status: 'failed', error: 'Sem URL de vídeo no payload do webhook' },
      });
      return;
    }

    let storedUrl: string;

    if (existing.audioUrl) {
      // Faz o mux do áudio do usuário no vídeo gerado.
      try {
        const [{ buffer: videoBuffer }, { buffer: audioBuffer }] = await Promise.all([
          fetchToBuffer(videoUrl),
          fetchToBuffer(existing.audioUrl),
        ]);

        const muxed = await muxAudioIntoVideo(videoBuffer, audioBuffer);
        const key = `videos/${randomUUID()}.mp4`;
        storedUrl = await uploadToR2(key, muxed, 'video/mp4');
      } catch (muxError) {
        // Degradação graciosa: se o mux falhar, guarda o vídeo original
        // (com o áudio nativo do Seedance) para não perder o resultado.
        console.error('Mux de áudio falhou, salvando vídeo original:', muxError);
        storedUrl = await downloadAndStoreVideo(videoUrl);
      }
    } else {
      // Sem áudio do usuário: apenas move o MP4 para o R2.
      storedUrl = await downloadAndStoreVideo(videoUrl);
    }

    await prisma.video.update({
      where: { id: videoId },
      data: { status: 'completed', videoUrl: storedUrl },
    });
  } catch (error) {
    console.error('Webhook processing error:', error);
    try {
      await prisma.video.update({
        where: { id: videoId },
        data: {
          status: 'failed',
          error:
            error instanceof Error ? error.message : 'Erro interno no processamento',
        },
      });
    } catch (dbError) {
      console.error('Falha ao marcar vídeo como failed:', dbError);
    }
  }
}
