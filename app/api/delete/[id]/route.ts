import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteFromR2 } from '@/lib/r2';

export const runtime = 'nodejs';

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const video = await prisma.video.findUnique({
      where: { id: params.id },
      select: { id: true, videoUrl: true, imageUrl: true, audioUrl: true },
    });

    if (!video) {
      return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }

    // Deleta os arquivos do R2 (vídeo, imagem de referência e áudio).
    await Promise.allSettled([
      video.videoUrl ? deleteFromR2(video.videoUrl) : Promise.resolve(),
      video.imageUrl ? deleteFromR2(video.imageUrl) : Promise.resolve(),
      video.audioUrl ? deleteFromR2(video.audioUrl) : Promise.resolve(),
    ]);

    await prisma.video.delete({ where: { id: params.id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete error:', error);
    return NextResponse.json({ error: 'Failed to delete video' }, { status: 500 });
  }
}
