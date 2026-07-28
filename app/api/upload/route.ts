import { NextRequest, NextResponse } from 'next/server';
import { uploadToR2 } from '@/lib/r2';
import { randomUUID } from 'crypto';

export const runtime = 'nodejs';
export const maxDuration = 30;

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AUDIO_TYPES = [
  'audio/mpeg', // mp3
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4', // m4a/aac em container mp4
  'audio/aac',
  'audio/x-m4a',
];

const MAX_IMAGE = 10 * 1024 * 1024; // 10 MB
const MAX_AUDIO = 20 * 1024 * 1024; // 20 MB

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/x-m4a': 'm4a',
};

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();

    // Aceita tanto o campo genérico `file` quanto os legados `image`/`audio`.
    const kindRaw = (formData.get('kind') as string | null) ?? '';
    const file =
      (formData.get('file') as File | null) ??
      (formData.get('image') as File | null) ??
      (formData.get('audio') as File | null);

    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado' }, { status: 400 });
    }

    // Determina o tipo (image | audio) a partir do campo `kind` ou do mimetype.
    const kind =
      kindRaw === 'image' || kindRaw === 'audio'
        ? kindRaw
        : file.type.startsWith('audio/')
        ? 'audio'
        : 'image';

    const allowed = kind === 'audio' ? AUDIO_TYPES : IMAGE_TYPES;
    const maxSize = kind === 'audio' ? MAX_AUDIO : MAX_IMAGE;

    if (!allowed.includes(file.type)) {
      return NextResponse.json(
        {
          error:
            kind === 'audio'
              ? 'Formato de áudio não suportado. Use MP3, WAV, M4A/AAC ou OGG.'
              : 'Formato de imagem não suportado. Use JPEG, PNG ou WebP.',
        },
        { status: 400 }
      );
    }

    if (file.size > maxSize) {
      return NextResponse.json(
        {
          error:
            kind === 'audio'
              ? 'Áudio muito grande. Máximo 20MB.'
              : 'Imagem muito grande. Máximo 10MB.',
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = EXT[file.type] ?? (kind === 'audio' ? 'mp3' : 'jpg');
    const folder = kind === 'audio' ? 'audios' : 'references';
    const key = `${folder}/${randomUUID()}.${ext}`;

    const url = await uploadToR2(key, buffer, file.type);

    return NextResponse.json({ url, key, kind });
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json(
      { error: 'Falha ao fazer upload do arquivo' },
      { status: 500 }
    );
  }
}
