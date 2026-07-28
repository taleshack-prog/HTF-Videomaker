import { spawn } from 'child_process';
import { writeFile, readFile, unlink, mkdtemp } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
// ffmpeg-static exporta o caminho do binário estático (string).
import ffmpegPath from 'ffmpeg-static';

/**
 * Faz o mux de uma faixa de áudio em um vídeo MP4.
 *
 * Comportamento:
 *  - Copia o stream de vídeo sem reencodar (`-c:v copy`) → rápido e sem perda.
 *  - Reencoda o áudio para AAC (compatível com MP4/navegadores).
 *  - `apad` + `-shortest`: o áudio é preenchido com silêncio se for mais curto
 *    que o vídeo, e cortado se for mais longo. O resultado tem exatamente a
 *    duração do vídeo (nunca corta o vídeo gerado).
 *  - O áudio do usuário SUBSTITUI qualquer áudio existente no vídeo.
 *
 * Retorna o buffer do MP4 resultante.
 */
export async function muxAudioIntoVideo(
  videoBuffer: Buffer,
  audioBuffer: Buffer
): Promise<Buffer> {
  if (!ffmpegPath) {
    throw new Error('Binário do FFmpeg (ffmpeg-static) não encontrado');
  }

  const dir = await mkdtemp(join(tmpdir(), 'mux-'));
  const inVideo = join(dir, 'in.mp4');
  const inAudio = join(dir, 'in-audio');
  const outVideo = join(dir, 'out.mp4');

  try {
    await writeFile(inVideo, videoBuffer);
    await writeFile(inAudio, audioBuffer);

    const args = [
      '-y',
      '-i', inVideo,
      '-i', inAudio,
      '-filter_complex', '[1:a]apad[a]',
      '-map', '0:v:0',
      '-map', '[a]',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      '-movflags', '+faststart',
      outVideo,
    ];

    await runFfmpeg(ffmpegPath, args);

    return await readFile(outVideo);
  } finally {
    // Limpeza best-effort dos temporários.
    await Promise.allSettled([
      unlink(inVideo),
      unlink(inAudio),
      unlink(outVideo),
    ]);
  }
}

function runFfmpeg(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      // Mantém apenas os últimos ~4KB para não estourar memória em logs.
      if (stderr.length > 4096) stderr = stderr.slice(-4096);
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg saiu com código ${code}: ${stderr}`));
    });
  });
}
