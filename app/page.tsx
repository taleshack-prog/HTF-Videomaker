'use client';

import { useState, useCallback, useRef, useEffect } from 'react';

interface VideoResult {
  id: string;
  status: string;
  videoUrl?: string;
  error?: string;
  prompt: string;
  imageUrl?: string;
  audioUrl?: string;
  aspectRatio?: string;
  createdAt?: string;
}

interface HistoryItem {
  id: string;
  prompt: string;
  status: string;
  videoUrl?: string;
  imageUrl?: string;
  audioUrl?: string;
  createdAt: string;
}

const ESTIMATED_TIME_SECONDS = 45; // Seedance Fast leva ~30-60s
const POLL_INTERVAL_MS = 2000;
const TIMEOUT_SECONDS = 300; // desiste após 3min (mux de áudio adiciona tempo)

export default function Home() {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [duration, setDuration] = useState(5);
  const [loading, setLoading] = useState(false);
  const [video, setVideo] = useState<VideoResult | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Upload de imagem de referência
  const [referencePreview, setReferencePreview] = useState<string | null>(null);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Upload de áudio (novo)
  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioPreview, setAudioPreview] = useState<string | null>(null);
  const [uploadedAudioUrl, setUploadedAudioUrl] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // Progresso
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [statusText, setStatusText] = useState('');

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/history');
      if (res.ok) {
        const data = await res.json();
        setHistory(data.videos ?? []);
      }
    } catch {
      // silencioso
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  // Limpa timers e object URLs ao desmontar.
  useEffect(() => {
    return () => {
      stopPolling();
      if (referencePreview) URL.revokeObjectURL(referencePreview);
      if (audioPreview) URL.revokeObjectURL(audioPreview);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startTimer = useCallback(() => {
    startTimeRef.current = Date.now();
    setElapsed(0);
    setProgress(0);
    timerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - startTimeRef.current) / 1000);
      setElapsed(secs);
      const estimatedProgress = Math.min(
        95,
        Math.round((secs / ESTIMATED_TIME_SECONDS) * 85)
      );
      setProgress(estimatedProgress);
    }, 1000);
  }, []);

  // ---- Upload de imagem ----
  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (referencePreview) URL.revokeObjectURL(referencePreview);
    setReferencePreview(URL.createObjectURL(file));
    setUploadingImage(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'image');
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setUploadedImageUrl(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar a imagem.');
      setReferencePreview(null);
      setUploadedImageUrl(null);
    } finally {
      setUploadingImage(false);
    }
  };

  const removeImage = () => {
    if (referencePreview) URL.revokeObjectURL(referencePreview);
    setReferencePreview(null);
    setUploadedImageUrl(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  // ---- Upload de áudio (novo) ----
  const handleAudioSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (audioPreview) URL.revokeObjectURL(audioPreview);
    setAudioPreview(URL.createObjectURL(file));
    setAudioName(file.name);
    setUploadingAudio(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'audio');
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setUploadedAudioUrl(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar o áudio.');
      if (audioPreview) URL.revokeObjectURL(audioPreview);
      setAudioPreview(null);
      setAudioName(null);
      setUploadedAudioUrl(null);
    } finally {
      setUploadingAudio(false);
    }
  };

  const removeAudio = () => {
    if (audioPreview) URL.revokeObjectURL(audioPreview);
    setAudioPreview(null);
    setAudioName(null);
    setUploadedAudioUrl(null);
    if (audioInputRef.current) audioInputRef.current.value = '';
  };

  // ---- Geração ----
  const generateVideo = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError('');
    setVideo(null);
    setProgress(0);
    setElapsed(0);
    setStatusText('Iniciando geração...');
    stopPolling();

    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          aspectRatio,
          duration,
          imageUrl: uploadedImageUrl,
          audioUrl: uploadedAudioUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao iniciar geração');
      }

      setStatusText('Vídeo sendo gerado pela IA...');
      startTimer();
      pollStatus(data.id);

      timeoutRef.current = setTimeout(() => {
        stopPolling();
        setLoading(false);
        setProgress(0);
        setError(
          'A geração excedeu o tempo limite. Pode ser um problema temporário na API de vídeo. Tente novamente com um prompt diferente.'
        );
      }, TIMEOUT_SECONDS * 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado');
      setLoading(false);
    }
  };

  const pollStatus = (videoId: string) => {
    pollingRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/status/${videoId}`);
        const data: VideoResult = await res.json();

        if (data.status === 'completed') {
          setVideo(data);
          setProgress(100);
          setStatusText('✅ Vídeo pronto!');
          setLoading(false);
          stopPolling();
          fetchHistory();
        } else if (data.status === 'failed') {
          setError(data.error || 'A geração do vídeo falhou');
          setLoading(false);
          stopPolling();
        } else {
          const secs = Math.floor((Date.now() - startTimeRef.current) / 1000);
          setStatusText(
            secs < 30
              ? 'Renderizando cenas...'
              : secs < 60
              ? 'Quase lá, aplicando detalhes finais...'
              : uploadedAudioUrl
              ? 'Sincronizando o áudio ao vídeo...'
              : 'Ainda processando... pode levar mais alguns segundos'
          );
        }
      } catch {
        // Erro de rede silencioso — tenta de novo no próximo intervalo.
      }
    }, POLL_INTERVAL_MS);
  };

  const loadFromHistory = (item: HistoryItem) => {
    setPrompt(item.prompt);
    if (item.videoUrl) {
      setVideo({
        id: item.id,
        status: 'completed',
        videoUrl: item.videoUrl,
        prompt: item.prompt,
        imageUrl: item.imageUrl,
        audioUrl: item.audioUrl,
        createdAt: item.createdAt,
      });
    }
    setShowHistory(false);
  };

  const deleteVideo = async (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    if (!confirm('Tem certeza que deseja excluir este vídeo?')) return;
    try {
      const res = await fetch(`/api/delete/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setHistory((prev) => prev.filter((v) => v.id !== id));
      if (video?.id === id) {
        setVideo(null);
        setPrompt('');
      }
    } catch {
      setError('Falha ao excluir vídeo');
    }
  };

  const resetForm = () => {
    setVideo(null);
    setPrompt('');
    removeImage();
    removeAudio();
    setProgress(0);
    setElapsed(0);
  };

  const progressBarClass =
    progress >= 100
      ? 'bg-gradient-to-r from-emerald-400 to-green-500'
      : 'bg-gradient-to-r from-cyan-400 to-purple-500';

  const busy = loading || uploadingImage || uploadingAudio;

  return (
    <main className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white">
      <div className="mx-auto max-w-4xl px-4 py-12">
        {/* Header */}
        <div className="mb-12 flex items-center justify-between">
          <div>
            <h1 className="text-5xl font-bold tracking-tight">
              <span className="bg-gradient-to-r from-purple-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
                HTF VideoMaker
              </span>
            </h1>
            <p className="mt-3 text-lg text-gray-400">
              Crie vídeos com IA em segundos
            </p>
          </div>

          {history.length > 0 && (
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="flex items-center gap-2 rounded-xl border border-gray-600 px-4 py-2 text-sm text-gray-300 transition-colors hover:bg-gray-700"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Histórico ({history.length})
            </button>
          )}
        </div>

        {/* Painel de Histórico */}
        {showHistory && (
          <div className="mb-8 rounded-2xl border border-gray-700 bg-gray-800/50 p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-200">📋 Últimos vídeos</h2>
              <button
                onClick={() => setShowHistory(false)}
                className="text-sm text-gray-500 hover:text-gray-300"
              >
                Fechar
              </button>
            </div>

            {history.length === 0 ? (
              <p className="text-gray-500">Nenhum vídeo gerado ainda.</p>
            ) : (
              <div className="space-y-3">
                {history.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => loadFromHistory(item)}
                    className="group relative flex cursor-pointer items-center gap-4 rounded-xl border border-gray-700 bg-gray-900/30 p-4 transition-colors hover:border-gray-500"
                  >
                    <div className="flex h-16 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-700">
                      {item.videoUrl ? (
                        <video
                          src={item.videoUrl}
                          className="h-full w-full object-cover"
                          preload="metadata"
                          muted
                        />
                      ) : (
                        <svg className="h-6 w-6 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-200">
                        {item.prompt}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {new Date(item.createdAt).toLocaleString('pt-BR')}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {item.imageUrl && (
                          <span className="inline-flex items-center gap-1 text-xs text-cyan-400">
                            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            Imagem
                          </span>
                        )}
                        {item.audioUrl && (
                          <span className="inline-flex items-center gap-1 text-xs text-purple-400">
                            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                            </svg>
                            Áudio
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-shrink-0 items-center gap-2">
                      {item.status === 'completed' ? (
                        <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs text-emerald-400">
                          Pronto
                        </span>
                      ) : item.status === 'failed' ? (
                        <span className="rounded-full bg-red-500/20 px-2.5 py-1 text-xs text-red-400">
                          Falha
                        </span>
                      ) : (
                        <span className="rounded-full bg-yellow-500/20 px-2.5 py-1 text-xs text-yellow-400">
                          Processando
                        </span>
                      )}

                      <button
                        onClick={(e) => deleteVideo(item.id, e)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-red-500/20 hover:text-red-400 group-hover:text-gray-400"
                        title="Excluir vídeo"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Form */}
        <div className="rounded-2xl border border-gray-700 bg-gray-800/50 p-8 backdrop-blur">
          <div className="space-y-6">
            {/* Prompt */}
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-300">
                O que você quer ver no vídeo?
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ex: Um drone voando sobre o oceano ao pôr do sol, câmera lenta..."
                className="w-full rounded-xl border border-gray-600 bg-gray-900/50 p-4 text-white placeholder-gray-500 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                rows={3}
                disabled={loading}
              />
            </div>

            {/* Uploads: imagem + áudio */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Imagem de referência */}
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">
                  Imagem de referência (opcional)
                </label>
                {referencePreview ? (
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={referencePreview}
                      alt="Referência"
                      className="h-32 w-32 rounded-xl object-cover"
                    />
                    <button
                      onClick={removeImage}
                      disabled={loading || uploadingImage}
                      className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white transition-colors hover:bg-red-400 disabled:opacity-50"
                    >
                      ✕
                    </button>
                    {uploadingImage && (
                      <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50">
                        <Spinner />
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => imageInputRef.current?.click()}
                    disabled={loading}
                    className="flex h-32 w-full items-center justify-center rounded-xl border-2 border-dashed border-gray-600 text-gray-400 transition-colors hover:border-gray-500 hover:text-gray-300 disabled:opacity-50"
                  >
                    <div className="text-center">
                      <svg className="mx-auto h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <p className="mt-2 text-sm">Clique para adicionar imagem</p>
                      <p className="text-xs text-gray-500">JPEG, PNG ou WebP • Máx 10MB</p>
                    </div>
                  </button>
                )}
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </div>

              {/* Áudio (novo) */}
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">
                  Áudio / trilha (opcional)
                </label>
                {audioPreview ? (
                  <div className="flex h-32 flex-col justify-center gap-2 rounded-xl border border-gray-600 bg-gray-900/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm text-gray-300" title={audioName ?? ''}>
                        🎵 {audioName}
                      </span>
                      <button
                        onClick={removeAudio}
                        disabled={loading || uploadingAudio}
                        className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-red-500 text-white transition-colors hover:bg-red-400 disabled:opacity-50"
                      >
                        ✕
                      </button>
                    </div>
                    <audio src={audioPreview} controls className="w-full" />
                    {uploadingAudio && (
                      <span className="flex items-center gap-2 text-xs text-gray-400">
                        <Spinner small /> Enviando áudio...
                      </span>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => audioInputRef.current?.click()}
                    disabled={loading}
                    className="flex h-32 w-full items-center justify-center rounded-xl border-2 border-dashed border-gray-600 text-gray-400 transition-colors hover:border-gray-500 hover:text-gray-300 disabled:opacity-50"
                  >
                    <div className="text-center">
                      <svg className="mx-auto h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                      </svg>
                      <p className="mt-2 text-sm">Clique para adicionar áudio</p>
                      <p className="text-xs text-gray-500">MP3, WAV, M4A • Máx 20MB</p>
                    </div>
                  </button>
                )}
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/aac,audio/x-m4a,audio/ogg,audio/webm"
                  onChange={handleAudioSelect}
                  className="hidden"
                />
                {audioPreview && (
                  <p className="mt-2 text-xs text-gray-500">
                    O áudio substituirá o som gerado pela IA no vídeo final.
                  </p>
                )}
              </div>
            </div>

            {/* Options */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">
                  Proporção
                </label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="w-full rounded-xl border border-gray-600 bg-gray-900/50 p-3 text-white focus:border-cyan-500 focus:outline-none"
                  disabled={loading}
                >
                  <option value="16:9">16:9 (Paisagem)</option>
                  <option value="9:16">9:16 (Retrato/Reels)</option>
                  <option value="1:1">1:1 (Quadrado)</option>
                </select>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">
                  Duração
                </label>
                <select
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="w-full rounded-xl border border-gray-600 bg-gray-900/50 p-3 text-white focus:border-cyan-500 focus:outline-none"
                  disabled={loading}
                >
                  <option value={5}>5 segundos</option>
                  <option value={10}>10 segundos</option>
                </select>
              </div>
            </div>

            {/* Generate button */}
            <button
              onClick={generateVideo}
              disabled={busy || !prompt.trim()}
              className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 px-6 py-3 font-semibold text-white transition-all hover:from-cyan-400 hover:to-purple-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <Spinner /> Gerando...
                </span>
              ) : uploadingImage || uploadingAudio ? (
                'Enviando arquivo...'
              ) : (
                'Gerar Vídeo'
              )}
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        {loading && (
          <div className="mt-6 rounded-xl border border-gray-700 bg-gray-800/50 p-6">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-gray-300">{statusText}</span>
              <span className="text-sm text-gray-500">{elapsed}s</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-gray-700">
              <div
                className={`h-full rounded-full transition-all duration-500 ease-out ${progressBarClass}`}
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-xs text-gray-500">
              <span>
                {progress < 30
                  ? 'Enviando para IA...'
                  : progress < 70
                  ? 'Renderizando...'
                  : 'Finalizando...'}
              </span>
              <span>~{ESTIMATED_TIME_SECONDS}s estimado</span>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mt-6 rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-red-400">
            <div className="flex items-start gap-3">
              <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <p className="font-medium">Erro na geração</p>
                <p className="mt-1 text-sm text-red-300">{error}</p>
                <button
                  onClick={() => setError('')}
                  className="mt-2 text-sm text-red-300 underline hover:text-red-200"
                >
                  Descartar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Result */}
        {video?.videoUrl && (
          <div className="mt-8">
            <div className="rounded-2xl border border-gray-700 bg-gray-800/50 p-6">
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/20">
                  <svg className="h-5 w-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h2 className="text-lg font-semibold text-gray-200">
                  Vídeo gerado com sucesso
                </h2>
              </div>

              <video
                controls
                autoPlay
                loop
                className="w-full rounded-xl"
                style={{
                  aspectRatio: (video.aspectRatio ?? aspectRatio).replace(':', '/'),
                }}
              >
                <source src={video.videoUrl} type="video/mp4" />
              </video>

              <p className="mt-3 text-sm italic text-gray-400">
                &ldquo;{video.prompt}&rdquo;
              </p>

              <div className="mt-3 flex flex-wrap gap-4">
                {video.imageUrl && (
                  <div className="flex items-center gap-2 text-sm text-cyan-400">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    Gerado a partir de imagem
                  </div>
                )}
                {video.audioUrl && (
                  <div className="flex items-center gap-2 text-sm text-purple-400">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                    </svg>
                    Áudio personalizado
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <a
                  href={video.videoUrl}
                  download
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-emerald-500"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  Baixar MP4
                </a>
                <button
                  onClick={resetForm}
                  className="inline-flex items-center gap-2 rounded-xl border border-gray-600 px-5 py-2.5 font-medium text-gray-300 transition-colors hover:bg-gray-700"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  Novo Vídeo
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function Spinner({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={`animate-spin ${small ? 'h-4 w-4' : 'h-5 w-5'} text-white`}
      viewBox="0 0 24 24"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
