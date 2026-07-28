/**
 * Client da Seedance 2.0 (fal.ai) — submissão assíncrona com webhook.
 *
 * Correções em relação à versão antiga:
 *  - Usa a fila (queue.fal.run) em vez do endpoint síncrono (fal.run).
 *    O webhook só é chamado quando submetemos pela fila.
 *  - O webhook é passado como query param `fal_webhook`, NÃO no corpo.
 *  - `duration` é enviado como string ("5" | "10"), conforme o schema.
 *  - Envia apenas campos suportados pelo Seedance 2.0 (removido
 *    `negative_prompt`, que não existe no schema atual e causa 422).
 */

const FAL_QUEUE_BASE = 'https://queue.fal.run';
const FAL_KEY = process.env.FAL_KEY;

export interface SeedanceInput {
  prompt: string;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  duration?: 5 | 10;
  resolution?: '480p' | '720p';
  /** Se presente, usa o endpoint image-to-video (imagem = primeiro frame). */
  imageUrl?: string;
  /**
   * Se true, o Seedance gera áudio nativo. Quando o usuário envia o próprio
   * áudio (mux via FFmpeg no webhook), desligamos para não desperdiçar
   * processamento — o áudio nativo seria substituído de qualquer forma.
   */
  generateAudio?: boolean;
  /** URL absoluta para onde a fal.ai enviará o callback quando terminar. */
  webhookUrl: string;
}

/**
 * Submete a geração e retorna o request_id da fal.ai.
 * O resultado chega de forma assíncrona pelo webhook.
 */
export async function submitVideoGeneration(input: SeedanceInput): Promise<string> {
  if (!FAL_KEY) {
    throw new Error('FAL_KEY não configurada no ambiente');
  }

  const model = input.imageUrl
    ? 'bytedance/seedance-2.0/fast/image-to-video'
    : 'bytedance/seedance-2.0/fast/text-to-video';

  const endpoint = `${FAL_QUEUE_BASE}/${model}?fal_webhook=${encodeURIComponent(
    input.webhookUrl
  )}`;

  const body: Record<string, unknown> = {
    prompt: input.prompt,
    aspect_ratio: input.aspectRatio ?? '16:9',
    duration: String(input.duration ?? 5),
    resolution: input.resolution ?? '720p',
    generate_audio: input.generateAudio ?? true,
  };

  if (input.imageUrl) {
    body.image_url = input.imageUrl;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Key ${FAL_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Seedance submission failed: ${response.status} - ${err}`);
  }

  // A fila retorna { request_id, response_url, status_url, cancel_url }
  const data: { request_id: string } = await response.json();
  return data.request_id;
}
