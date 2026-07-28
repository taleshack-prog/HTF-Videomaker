import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const videos = await prisma.video.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        prompt: true,
        status: true,
        videoUrl: true,
        imageUrl: true,
        audioUrl: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ videos });
  } catch (error) {
    console.error('History error:', error);
    return NextResponse.json({ videos: [] });
  }
}
