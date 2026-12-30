import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ASSETS_DIR = path.join(process.cwd(), 'server', 'assets');
const PK_LOGO_PNG = path.join(ASSETS_DIR, 'pk-logo.png');
const PK_COVER_JPG = path.join(ASSETS_DIR, 'pk-cover.jpg');

const MAX_FFMPEG_FILE_BYTES = 120 * 1024 * 1024; // 120MB safety cap

export interface BrandMediaResult {
  filePath: string;
  contentType: string;
  ext: string;
  branded: boolean;
  cleanup: () => void;
}

function safeUnlink(target: string): void {
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // Ignore cleanup errors
  }
}

function makeTempPath(suffix: string): string {
  return path.join(os.tmpdir(), `pkall-${crypto.randomUUID()}${suffix}`);
}

export async function brandVideoWithPkLogo(
  inputPath: string,
  title: string
): Promise<BrandMediaResult> {
  const outputPath = makeTempPath('-branded.mp4');
  const cleanup = () => {
    safeUnlink(inputPath);
    safeUnlink(outputPath);
  };

  try {
    const stat = fs.statSync(inputPath);
    if (!fs.existsSync(PK_LOGO_PNG) || stat.size > MAX_FFMPEG_FILE_BYTES) {
      return {
        filePath: inputPath,
        contentType: 'video/mp4',
        ext: '.mp4',
        branded: false,
        cleanup: () => safeUnlink(inputPath),
      };
    }

    const safeTitle = title.replace(/[\r\n]/g, ' ').slice(0, 120) || 'PK All Video';
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-i',
        PK_LOGO_PNG,
        '-filter_complex',
        '[1:v]scale=96:96[wm];[0:v][wm]overlay=W-w-18:18:format=auto',
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        '-metadata',
        `title=${safeTitle}`,
        '-metadata',
        'comment=PK All Official',
        outputPath,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1024) {
      return {
        filePath: outputPath,
        contentType: 'video/mp4',
        ext: '.mp4',
        branded: true,
        cleanup,
      };
    }
  } catch {
    safeUnlink(outputPath);
  }

  return {
    filePath: inputPath,
    contentType: 'video/mp4',
    ext: '.mp4',
    branded: false,
    cleanup: () => safeUnlink(inputPath),
  };
}

export async function brandAudioWithPkLogo(
  inputPath: string,
  title: string,
  artist?: string
): Promise<BrandMediaResult> {
  const outputPath = makeTempPath('-branded.mp3');
  const cleanup = () => {
    safeUnlink(inputPath);
    safeUnlink(outputPath);
  };

  try {
    const stat = fs.statSync(inputPath);
    if (!fs.existsSync(PK_COVER_JPG) || stat.size > MAX_FFMPEG_FILE_BYTES) {
      return {
        filePath: inputPath,
        contentType: 'audio/mpeg',
        ext: '.mp3',
        branded: false,
        cleanup: () => safeUnlink(inputPath),
      };
    }

    const safeTitle = title.replace(/[\r\n]/g, ' ').slice(0, 120) || 'PK All Track';
    const safeArtist = (artist || 'PK All Official').replace(/[\r\n]/g, ' ').slice(0, 80);

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-i',
        PK_COVER_JPG,
        '-map',
        '0:a:0',
        '-map',
        '1:0',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-c:v',
        'mjpeg',
        '-id3v2_version',
        '3',
        '-metadata:s:v',
        'title=PK All Official Cover',
        '-metadata:s:v',
        'comment=Cover (front)',
        '-metadata',
        `title=${safeTitle}`,
        '-metadata',
        `artist=${safeArtist}`,
        '-metadata',
        'album=PK All Official',
        '-metadata',
        'comment=Downloaded from PK All Official',
        outputPath,
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1024) {
      return {
        filePath: outputPath,
        contentType: 'audio/mpeg',
        ext: '.mp3',
        branded: true,
        cleanup,
      };
    }
  } catch {
    safeUnlink(outputPath);
  }

  return {
    filePath: inputPath,
    contentType: 'audio/mpeg',
    ext: '.mp3',
    branded: false,
    cleanup: () => safeUnlink(inputPath),
  };
}

export async function writeBufferToTempFile(buf: Buffer, ext: string): Promise<string> {
  const safeExt = /^\.[a-z0-9]{1,8}$/i.test(ext) ? ext : '.bin';
  const tempPath = makeTempPath(safeExt);
  await fs.promises.writeFile(tempPath, buf);
  return tempPath;
}
