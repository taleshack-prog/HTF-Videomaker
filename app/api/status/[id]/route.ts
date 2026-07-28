import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const video = await prisma.video.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        status: true,
        videoUrl: true,
        error: true,
        prompt: true,
        imageUrl: true,
        audioUrl: true,
        aspectRatio: true,
        duration: true,
        createdAt: true,
      },
    });

    if (!video) {
      return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }

    return NextResponse.json(video);
  } catch (error) {
    console.error('Status error:', error);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
