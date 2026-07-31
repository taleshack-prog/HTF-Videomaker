import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY = process.env.R2_ACCESS_KEY;
const R2_SECRET_KEY = process.env.R2_SECRET_KEY;
const R2_BUCKET = process.env.R2_BUCKET;
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL || 'https://pub-efa1f7c2480849178dfd2652f9fe6cb1.r2.dev';

// Cliente criado sob demanda (lazy) para não quebrar o build quando as
// variáveis de ambiente ainda não estão disponíveis.
let _client: S3Client | null = null;

function getClient(): S3Client {
  if (_client) return _client;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY || !R2_SECRET_KEY || !R2_BUCKET) {
    throw new Error('Configuração do Cloudflare R2 incompleta (verifique as env vars)');
  }
  _client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY,
      secretAccessKey: R2_SECRET_KEY,
    },
  });
  return _client;
}

/** Faz upload de um buffer para o R2 e retorna a URL (pública ou assinada). */
export async function uploadToR2(
  key: string,
  body: Buffer,
  contentType: string
): Promise<string> {
  const client = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );

  if (R2_PUBLIC_URL) {
    return `${R2_PUBLIC_URL.replace(/\/$/, '')}/${key}`;
  }

  // Sem domínio público: gera uma signed URL válida por 7 dias.
  return await getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }),
    { expiresIn: 60 * 60 * 24 * 7 }
  );
}

/** Baixa um arquivo de uma URL externa e envia para o R2. */
export async function downloadAndStoreVideo(
  sourceUrl: string,
  prefix = 'videos'
): Promise<string> {
  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to download video: ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') ?? 'video/mp4';
  const key = `${prefix}/${randomUUID()}.mp4`;
  return await uploadToR2(key, buffer, contentType);
}

/** Baixa um arquivo de uma URL e retorna o buffer + content-type (para o mux). */
export async function fetchToBuffer(
  sourceUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch asset: ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
  return { buffer, contentType };
}

/** Deleta um objeto do R2 a partir da sua URL (pública ou assinada). */
export async function deleteFromR2(url: string): Promise<void> {
  if (!url) return;
  try {
    let key: string | null = null;

    if (R2_PUBLIC_URL && url.startsWith(R2_PUBLIC_URL.replace(/\/$/, ''))) {
      key = url.replace(R2_PUBLIC_URL.replace(/\/$/, '') + '/', '').split('?')[0];
    } else {
      // Extrai de signed URL: pega o segmento conhecido (videos/, references/, audios/)
      const match = url.match(/\/((?:videos|references|audios)\/[^/?]+)/);
      if (match) key = match[1];
    }

    if (!key) {
      console.warn('Não foi possível extrair a key do R2 da URL:', url.substring(0, 80));
      return;
    }

    const client = getClient();
    await client.send(
      new DeleteObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
      })
    );
  } catch (error) {
    // Loga mas não propaga — a deleção do registro no banco é prioritária.
    console.error('R2 deletion error:', error);
  }
}
