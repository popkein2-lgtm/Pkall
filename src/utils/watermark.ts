import { PK_TRANSPARENT_WATERMARK_SVG } from './brandAssets.ts';
import { buildCloudinaryWatermarkedUrl } from './watchBot.ts';
import { isEmbedOnlyUrl } from './videoLinks.ts';

export interface WatermarkStampOptions {
  maxDimension?: number;
  label?: string;
  quality?: number;
  forceCornerLogo?: boolean;
}

function loadImageElement(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawPkWatermarkOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  wmImg: HTMLImageElement | null,
  label = 'PK ALL OFFICIAL',
) {
  const minSide = Math.min(width, height);
  const pad = Math.max(14, Math.round(minSide * 0.032));

  // Top-right transparent PK All official logo
  if (wmImg && wmImg.naturalWidth > 0) {
    const logoSize = Math.max(40, Math.min(108, Math.round(minSide * 0.125)));
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.max(6, Math.round(logoSize * 0.14));
    ctx.globalAlpha = 0.94;
    ctx.drawImage(wmImg, width - logoSize - pad, pad, logoSize, logoSize);
    ctx.restore();
  }

  // Bottom-left crisp subtle PK ALL OFFICIAL brand stamp
  const fontSize = Math.max(12, Math.min(22, Math.round(minSide * 0.03)));
  ctx.save();
  ctx.font = `800 ${fontSize}px Outfit, system-ui, -apple-system, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const boxPadX = Math.round(fontSize * 0.72);
  const boxH = Math.round(fontSize * 1.9);
  const boxW = textWidth + boxPadX * 2;
  const boxX = pad;
  const boxY = height - boxH - pad;

  ctx.fillStyle = 'rgba(5, 8, 6, 0.72)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(boxH * 0.28));
  ctx.fill();

  ctx.strokeStyle = 'rgba(0, 255, 102, 0.45)';
  ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
  ctx.stroke();

  ctx.fillStyle = '#00FF66';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, boxX + boxPadX, boxY + boxH / 2 + 1);
  ctx.restore();
}

/**
 * Permanently stamps the official PK All logo watermark onto an image URL/dataURL
 * while preserving its full original aspect ratio (zero cropping).
 */
export async function stampWatermarkOnImageDataUrl(
  src: string,
  options: WatermarkStampOptions = {},
): Promise<string> {
  if (!src) return src;
  const maxDim = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.9;
  const label = options.label ?? 'PK ALL OFFICIAL';

  const img = await loadImageElement(src, src.startsWith('data:') ? undefined : 'anonymous');
  if (!img) return src;

  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;
  if (Math.max(targetW, targetH) > maxDim) {
    const scale = maxDim / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const wmImg = await loadImageElement(PK_TRANSPARENT_WATERMARK_SVG);
    drawPkWatermarkOnContext(ctx, targetW, targetH, wmImg, label);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return src;
  }
}

/**
 * Reads a user-selected image File, bakes the official PK All watermark onto it
 * with zero cropping, and returns both a data URL and a File ready for upload.
 */
export async function stampWatermarkOnFile(
  file: File,
  options: WatermarkStampOptions = {},
): Promise<{ dataUrl: string; file: File }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  const stampedUrl = await stampWatermarkOnImageDataUrl(rawDataUrl, options);
  try {
    const res = await fetch(stampedUrl);
    const blob = await res.blob();
    const safeBase = file.name.replace(/\.[^.]+$/, '') || 'pkall-cover';
    const stampedFile = new File([blob], `${safeBase}-pkall.jpg`, {
      type: blob.type || 'image/jpeg',
    });
    return { dataUrl: stampedUrl, file: stampedFile };
  } catch {
    return { dataUrl: stampedUrl, file };
  }
}

export interface WatermarkedDownloadParams {
  title: string;
  subtitle?: string;
  thumbnailUrl: string;
  mediaUrl?: string;
  downloadUrl?: string;
  mustWatermark: boolean;
  square?: boolean;
  mediaType?: 'audio' | 'video';
}

function getFileExtensionFromMimeOrUrl(
  mime: string,
  rawUrl: string,
  mediaType?: 'audio' | 'video',
): string {
  const m = mime.toLowerCase();
  if (mediaType === 'audio') {
    if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
    if (m.includes('wav')) return '.wav';
    if (m.includes('ogg')) return '.ogg';
    if (m.includes('flac')) return '.flac';
    if (m.includes('m4a') || (m.includes('mp4') && m.includes('audio'))) return '.m4a';
    return '.mp3';
  }
  if (m.includes('webm')) return '.webm';
  if (m.includes('quicktime')) return '.mov';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('mpeg') && m.includes('audio')) return '.mp3';
  if (m.includes('mp4') && m.includes('audio')) return '.m4a';
  if (m.includes('wav')) return '.wav';
  if (m.includes('flac')) return '.flac';
  if (m.includes('mp4')) return '.mp4';
  const pathOnly = rawUrl.split('?')[0].split('#')[0].toLowerCase();
  const match = pathOnly.match(/\.(mp4|webm|mov|m4v|ogv|ogg|mp3|wav|aac|m4a|flac)$/);
  return match ? `.${match[1]}` : '.mp4';
}

function isEmbedOnlyProvider(rawUrl: string): boolean {
  return isEmbedOnlyUrl(rawUrl);
}

async function ensureStoragePermission(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      await navigator.storage.persist();
    }
  } catch {
    // Non-blocking on browsers that don't expose persistent storage API
  }
}

async function saveBlobToDevice(blob: Blob, filename: string, ext: string): Promise<void> {
  await ensureStoragePermission();
  const win = window as Window & {
    showSaveFilePicker?: (opts: {
      suggestedName: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<{
      createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
    }>;
  };
  if (typeof win.showSaveFilePicker === 'function') {
    try {
      const accept: Record<string, string[]> =
        ext === '.mp3'
          ? { 'audio/mpeg': ['.mp3'] }
          : ext === '.mp4'
            ? { 'video/mp4': ['.mp4'] }
            : { [blob.type || 'application/octet-stream']: [ext] };
      const handle = await win.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: ext === '.mp3' ? 'MP3 Audio' : ext === '.mp4' ? 'MP4 Video' : 'Media File', accept }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      // Fall back to standard browser file download below
    }
  }
  const objUrl = URL.createObjectURL(blob);
  triggerAnchorDownload(objUrl, filename);
  window.setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
}

function triggerAnchorDownload(href: string, filename: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Downloads the REAL full video/audio file whenever a media/download URL exists:
 * - Cloudinary videos use server-side watermarked MP4 transform + attachment flag.
 * - Base64 data:video / data:audio uploads download directly as real video/audio files.
 * - Direct MP4/WebM/MOV/Dropbox/Google Drive/external video URLs stream via /api/media/download
 *   with Content-Disposition: attachment so the browser saves the full video (NOT a picture).
 * - Embed-only links (YouTube/Vimeo/Dailymotion) return 'embed_only' instead of silently saving a JPG.
 * - Falls back to a watermarked cover image ONLY when the item has no video/audio URL at all.
 */
export async function downloadWatermarkedMedia(
  params: WatermarkedDownloadParams,
): Promise<'cloudinary' | 'video' | 'canvas' | 'clean' | 'embed_only'> {
  const safeName =
    params.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'pkall-media';

  const sourceUrl = (params.downloadUrl || params.mediaUrl || '').trim();
  const suffix = params.mustWatermark ? '-pkall' : '-clean';

  // Request persistent storage permission on device when downloading files
  void ensureStoragePermission();

  // 1) Base64 uploaded video/audio file -> burn PK All logo / cover art via ffmpeg when required, then save real MP3/MP4
  if (sourceUrl.startsWith('data:video/') || sourceUrl.startsWith('data:audio/')) {
    const mimeMatch = sourceUrl.match(/^data:([^;]+);/);
    const mime = mimeMatch?.[1] || (params.mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4');
    const inferredType =
      params.mediaType || (sourceUrl.startsWith('data:audio/') ? 'audio' : 'video');
    if (params.mustWatermark && sourceUrl.length < 36_000_000) {
      try {
        const brandedRes = await fetch('/api/media/download-branded', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl: sourceUrl,
            title: params.title,
            artist: params.subtitle,
            mediaType: inferredType,
          }),
        });
        if (brandedRes.ok) {
          const brandedBlob = await brandedRes.blob();
          const brandedExt = inferredType === 'audio' ? '.mp3' : '.mp4';
          await saveBlobToDevice(brandedBlob, `${safeName}-pkall${brandedExt}`, brandedExt);
          return 'video';
        }
      } catch {
        // Fall through to direct save if branding route is unreachable
      }
    }
    const ext = getFileExtensionFromMimeOrUrl(mime, sourceUrl, inferredType);
    const res = await fetch(sourceUrl);
    const blob = await res.blob();
    await saveBlobToDevice(blob, `${safeName}${suffix}${ext}`, ext);
    return params.mustWatermark ? 'video' : 'clean';
  }

  // 2) Real remote URL (HTTP/HTTPS)
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    const inferredType =
      params.mediaType || (/\.(mp3|m4a|wav|ogg|flac)(\?.*)?$/i.test(sourceUrl) ? 'audio' : 'video');
    const ext = getFileExtensionFromMimeOrUrl('', sourceUrl, inferredType);

    // Try direct media proxy first when link isn't known embed-only
    let candidateUrl = sourceUrl;
    if (!isEmbedOnlyProvider(candidateUrl)) {
      if (params.mustWatermark) {
        const cloudUrl = buildCloudinaryWatermarkedUrl(candidateUrl, { attachment: true });
        if (cloudUrl) {
          triggerAnchorDownload(
            cloudUrl,
            `${safeName}-pkall${inferredType === 'audio' ? '.mp3' : '.mp4'}`,
          );
          return 'cloudinary';
        }
      }

      const proxyUrl = `/api/media/download?url=${encodeURIComponent(candidateUrl)}&title=${encodeURIComponent(
        params.title || safeName,
      )}&artist=${encodeURIComponent(params.subtitle || '')}&mediaType=${encodeURIComponent(
        inferredType,
      )}&watermark=${params.mustWatermark ? '1' : '0'}`;

      try {
        const mediaRes = await fetch(proxyUrl);
        const ct = (mediaRes.headers.get('content-type') || '').toLowerCase();
        const isRealMedia =
          mediaRes.ok &&
          !ct.startsWith('text/html') &&
          !ct.startsWith('image/') &&
          !ct.startsWith('application/json');
        if (isRealMedia) {
          const blob = await mediaRes.blob();
          if (blob.size > 0) {
            const finalExt =
              inferredType === 'audio'
                ? '.mp3'
                : ct.includes('webm')
                  ? '.webm'
                  : ct.includes('quicktime')
                    ? '.mov'
                    : ct.includes('mp4')
                      ? '.mp4'
                      : ext;
            await saveBlobToDevice(blob, `${safeName}${suffix}${finalExt}`, finalExt);
            return params.mustWatermark ? 'video' : 'clean';
          }
        }
      } catch {
        // Proceed to server link resolution below
      }
    }

    // Attempt to resolve the true direct audio/video stream from the page/link
    try {
      const resolveRes = await fetch('/api/media/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: candidateUrl, deep: true }),
      });
      if (resolveRes.ok) {
        const resolved = (await resolveRes.json()) as {
          directStreamUrl?: string | null;
        };
        const directUrl = resolved?.directStreamUrl?.trim();
        if (directUrl && /^https?:\/\//i.test(directUrl) && !/\.m3u8(\?|$)/i.test(directUrl)) {
          candidateUrl = directUrl;
          const retryProxyUrl = `/api/media/download?url=${encodeURIComponent(directUrl)}&title=${encodeURIComponent(
            params.title || safeName,
          )}&artist=${encodeURIComponent(params.subtitle || '')}&mediaType=${encodeURIComponent(
            inferredType,
          )}&watermark=${params.mustWatermark ? '1' : '0'}`;
          const retryRes = await fetch(retryProxyUrl);
          const retryCt = (retryRes.headers.get('content-type') || '').toLowerCase();
          if (
            retryRes.ok &&
            !retryCt.startsWith('text/html') &&
            !retryCt.startsWith('image/') &&
            !retryCt.startsWith('application/json')
          ) {
            const blob = await retryRes.blob();
            if (blob.size > 0) {
              const finalExt = inferredType === 'audio' ? '.mp3' : retryCt.includes('webm') ? '.webm' : '.mp4';
              await saveBlobToDevice(blob, `${safeName}${suffix}${finalExt}`, finalExt);
              return params.mustWatermark ? 'video' : 'clean';
            }
          }
        }
      }
    } catch {
      // Non-fatal
    }

    // If it was a direct media file URL (e.g. CORS/proxy hiccup on huge file), trigger direct file download
    if (
      !isEmbedOnlyProvider(candidateUrl) &&
      /\.(mp4|webm|mov|m4v|ogv|ogg|mp3|wav|aac|m4a|flac)(\?.*)?$/i.test(candidateUrl)
    ) {
      triggerAnchorDownload(candidateUrl, `${safeName}${suffix}${ext}`);
      return params.mustWatermark ? 'video' : 'clean';
    }

    // Never silently download a thumbnail picture when the user requested a real video/audio file!
    return 'embed_only';
  }

  // 3) No video/audio URL attached -> export high-res watermarked cover card only for non-video items
  const canvasW = params.square ? 900 : 1280;
  const canvasH = params.square ? 900 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#050806';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const img = await loadImageElement(
    params.thumbnailUrl,
    params.thumbnailUrl.startsWith('data:') ? undefined : 'anonymous',
  );
  if (img && img.naturalWidth > 0) {
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const frameRatio = canvasW / canvasH;
    let drawW = canvasW;
    let drawH = canvasH;
    let offsetX = 0;
    let offsetY = 0;
    if (imgRatio > frameRatio) {
      drawW = canvasH * imgRatio;
      offsetX = (canvasW - drawW) / 2;
    } else {
      drawH = canvasW / imgRatio;
      offsetY = (canvasH - drawH) / 2;
    }
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  }

  const grad = ctx.createLinearGradient(0, canvasH * 0.65, 0, canvasH);
  grad.addColorStop(0, 'rgba(5, 8, 6, 0)');
  grad.addColorStop(1, 'rgba(5, 8, 6, 0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, canvasH * 0.65, canvasW, canvasH * 0.35);

  const titleFont = params.square ? 28 : 32;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${titleFont}px Outfit, system-ui, sans-serif`;
  const clippedTitle = params.title.length > 44 ? `${params.title.slice(0, 42)}…` : params.title;
  const textX = params.mustWatermark ? Math.round(canvasW * 0.2) : 34;
  ctx.fillText(clippedTitle, params.square ? 28 : textX, canvasH - (params.square ? 92 : 44));
  if (params.subtitle) {
    ctx.fillStyle = '#B8C4BC';
    ctx.font = `500 ${Math.round(titleFont * 0.56)}px Outfit, system-ui, sans-serif`;
    const clippedSub =
      params.subtitle.length > 56 ? `${params.subtitle.slice(0, 54)}…` : params.subtitle;
    ctx.fillText(clippedSub, params.square ? 28 : textX, canvasH - (params.square ? 62 : 18));
  }
  ctx.restore();

  if (params.mustWatermark) {
    const wmImg = await loadImageElement(PK_TRANSPARENT_WATERMARK_SVG);
    drawPkWatermarkOnContext(ctx, canvasW, canvasH, wmImg, 'PK ALL OFFICIAL');
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  if (!blob) throw new Error('Unable to generate image file');

  const url = URL.createObjectURL(blob);
  triggerAnchorDownload(url, `${safeName}${params.mustWatermark ? '-pkall-watermarked' : '-clean'}.jpg`);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'canvas';
}
