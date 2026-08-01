import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { submitVideoGeneration } from '@/lib/seedance';
import { getBaseUrl } from '@/lib/base-url';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      prompt,
      aspectRatio = '16:9',
      duration = 5,
      imageUrl,
      audioUrl,
    } = body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return NextResponse.json({ error: 'prompt is required' }, { status: 400 });
    }

    // 1. Cria o registro no banco (status: pending)
    const video = await prisma.video.create({
      data: {
        prompt: prompt.replace(/--\w+\s+\S+/g, '').replace(/\s+/g, ' ').trim(),
        imageUrl: imageUrl || null,
        audioUrl: audioUrl || null,
        aspectRatio,
        duration: Number(duration),
        status: 'pending',
      },
    });

    // 2. Submete na Seedance com webhook apontando para nossa API.
    //    Se o usuário enviou áudio próprio, desligamos o áudio nativo do
    //    Seedance (será substituído pelo mux no webhook).
    const webhookSecret = process.env.FAL_WEBHOOK_SECRET;
    const webhookUrl =
      `${getBaseUrl()}/api/webhook/seedance?id=${video.id}` +
      (webhookSecret ? `&secret=${encodeURIComponent(webhookSecret)}` : '');

    try {
      const seedanceId = await submitVideoGeneration({
        prompt: video.prompt,
        aspectRatio: aspectRatio as '16:9' | '9:16' | '1:1',
        duration: Number(duration) as 5 | 10,
        imageUrl: imageUrl || undefined,
        generateAudio: !audioUrl,
        webhookUrl,
      });

      // 3. Atualiza com o request_id da Seedance
      await prisma.video.update({
        where: { id: video.id },
        data: { seedanceId, status: 'processing' },
      });
    } catch (submitError) {
      // Marca como falho para o frontend parar o polling imediatamente.
      await prisma.video.update({
        where: { id: video.id },
        data: {
          status: 'failed',
          error:
            submitError instanceof Error
              ? submitError.message
              : 'Falha ao submeter na Seedance',
        },
      });
      throw submitError;
    }

    return NextResponse.json({
      id: video.id,
      status: 'processing',
      message: 'Video generation started',
    });
  } catch (error) {
    console.error('Generate error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal error' },
      { status: 500 }
    );
  }
}
