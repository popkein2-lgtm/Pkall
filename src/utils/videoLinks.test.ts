import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYouTubeEmbedUrl,
  detectVideoLink,
  getDailymotionId,
  getDirectDownloadUrl,
  getEmbedCropScaleClass,
  getGoogleDriveFileId,
  getInstagramMedia,
  getStreamableId,
  getTikTokVideoId,
  getTwitchVideoId,
  getVimeoId,
  getWistiaId,
  getYouTubeId,
  inferMediaExtension,
  isEmbedOnlyUrl,
  isFacebookVideoUrl,
  supportsEmbedPostMessage,
} from './videoLinks.ts';

test('detects YouTube, Shorts, Vimeo, Dailymotion, Google Drive, and social media links', () => {
  assert.equal(getYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getVimeoId('https://vimeo.com/76979871'), '76979871');
  assert.equal(getDailymotionId('https://www.dailymotion.com/video/x8abcde'), 'x8abcde');
  assert.equal(getGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'), '1AbCdEfGhIjKlMnOpQr');
  assert.equal(getTikTokVideoId('https://www.tiktok.com/@creator/video/7234567890123456789'), '7234567890123456789');
  assert.deepEqual(getInstagramMedia('https://www.instagram.com/reel/CxYz12345/'), { kind: 'reel', id: 'CxYz12345' });
  assert.equal(isFacebookVideoUrl('https://www.facebook.com/watch/?v=1234567890'), true);
  assert.equal(isFacebookVideoUrl('https://fb.watch/abc123def/'), true);
  assert.equal(getStreamableId('https://streamable.com/abc123'), 'abc123');
  assert.equal(getWistiaId('https://fast.wistia.net/embed/iframe/avk9twrrbn'), 'avk9twrrbn');
  assert.equal(getTwitchVideoId('https://www.twitch.tv/videos/123456789'), '123456789');
});

test('detectVideoLink resolves branding-free autoplay-ready embed URLs and download helpers for all providers', () => {
  const yt = detectVideoLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(yt?.provider, 'youtube');
  assert.ok(yt?.embedUrl?.startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'));
  assert.ok(buildYouTubeEmbedUrl('dQw4w9WgXcQ', true).startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?'));
  assert.ok(yt?.embedUrl?.includes('controls=0'));
  assert.ok(yt?.embedUrl?.includes('iv_load_policy=3'));
  assert.ok(yt?.embedUrl?.includes('modestbranding=1'));
  assert.ok(yt?.embedUrl?.includes('mute=1'));
  assert.equal(yt?.autoPosterUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(getDirectDownloadUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(isEmbedOnlyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(supportsEmbedPostMessage('youtube'), true);

  const vimeo = detectVideoLink('https://vimeo.com/76979871/abcdef12');
  assert.equal(vimeo?.provider, 'vimeo');
  assert.ok(vimeo?.embedUrl?.includes('title=0'));
  assert.ok(vimeo?.embedUrl?.includes('byline=0'));
  assert.ok(vimeo?.embedUrl?.includes('controls=0'));
  assert.ok(vimeo?.embedUrl?.includes('muted=1'));
  assert.ok(vimeo?.embedUrl?.includes('dnt=1'));
  assert.ok(vimeo?.embedUrl?.includes('h=abcdef12'));
  assert.equal(isEmbedOnlyUrl('https://vimeo.com/76979871'), true);
  assert.equal(supportsEmbedPostMessage('vimeo'), true);

  const dm = detectVideoLink('https://www.dailymotion.com/video/x8abcde');
  assert.equal(dm?.provider, 'dailymotion');
  assert.ok(dm?.embedUrl?.includes('ui-logo=0'));
  assert.ok(dm?.embedUrl?.includes('controls=0'));
  assert.ok(dm?.embedUrl?.includes('mute=1'));
  assert.ok(dm?.embedUrl?.includes('api=postMessage'));
  assert.equal(isEmbedOnlyUrl('https://www.dailymotion.com/video/x8abcde'), true);
  assert.equal(supportsEmbedPostMessage('dailymotion'), true);

  const gdrive = detectVideoLink('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view');
  assert.equal(gdrive?.provider, 'gdrive');
  assert.ok(gdrive?.embedUrl?.includes('rm=minimal'));
  assert.equal(supportsEmbedPostMessage('gdrive'), false);
  assert.equal(isEmbedOnlyUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'), false);
  assert.equal(
    getDirectDownloadUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'),
    'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQr'
  );

  const tiktok = detectVideoLink('https://www.tiktok.com/@creator/video/7234567890123456789');
  assert.equal(tiktok?.provider, 'tiktok');
  assert.ok(tiktok?.embedUrl?.includes('controls=0'));
  assert.ok(tiktok?.embedUrl?.includes('muted=1'));
  assert.ok(tiktok?.embedUrl?.includes('music_info=0'));
  assert.equal(isEmbedOnlyUrl('https://www.tiktok.com/@creator/video/7234567890123456789'), true);
  assert.equal(supportsEmbedPostMessage('tiktok'), true);

  const ig = detectVideoLink('https://www.instagram.com/reel/CxYz12345/');
  assert.equal(ig?.provider, 'instagram');
  assert.equal(ig?.embedUrl, 'https://www.instagram.com/reel/CxYz12345/embed/');
  assert.equal(isEmbedOnlyUrl('https://www.instagram.com/reel/CxYz12345/'), true);
  assert.equal(supportsEmbedPostMessage('instagram'), false);

  const fb = detectVideoLink('https://www.facebook.com/watch/?v=1234567890');
  assert.equal(fb?.provider, 'facebook');
  assert.ok(fb?.embedUrl?.includes('show_text=false'));
  assert.ok(fb?.embedUrl?.includes('muted=false'));
  assert.ok(fb?.embedUrl?.includes('controls=true'));

  const streamable = detectVideoLink('https://streamable.com/abc123');
  assert.equal(streamable?.provider, 'streamable');
  assert.equal(streamable?.embedUrl, 'https://streamable.com/e/abc123?autoplay=1&muted=0');

  const wistia = detectVideoLink('https://company.wistia.com/medias/avk9twrrbn');
  assert.equal(wistia?.provider, 'wistia');
  assert.ok(wistia?.embedUrl?.includes('playbar=true'));
  assert.ok(wistia?.embedUrl?.includes('muted=false'));

  const twitch = detectVideoLink('https://www.twitch.tv/videos/123456789');
  assert.equal(twitch?.provider, 'twitch');
  assert.ok(twitch?.embedUrl?.includes('controls=true'));

  assert.equal(getEmbedCropScaleClass('youtube'), 'scale-[1.16]');
  assert.equal(getEmbedCropScaleClass('tiktok'), 'scale-[1.16]');
  assert.equal(getEmbedCropScaleClass('vimeo'), 'scale-[1.10]');
  assert.equal(getEmbedCropScaleClass('gdrive'), 'scale-[1.02]');

  assert.ok(
    getDirectDownloadUrl('https://www.dropbox.com/s/abc123/video.mp4?dl=0')?.includes('dl=1')
  );
  assert.equal(inferMediaExtension('https://cdn.example.com/movie.webm?token=1'), '.webm');

  const cloud = detectVideoLink('https://res.cloudinary.com/demo/video/upload/v1/dog.mp4');
  assert.equal(cloud?.provider, 'cloudinary');
  assert.ok(cloud?.autoPosterUrl?.includes('.jpg'));

  const dropbox = detectVideoLink('https://www.dropbox.com/s/abc123/video.mp4?dl=0');
  assert.equal(dropbox?.provider, 'dropbox');
  assert.ok(dropbox?.normalizedUrl.includes('raw=1'));

  const direct = detectVideoLink('https://archive.org/download/sample/clip.mp4');
  assert.equal(direct?.provider, 'direct');

  const external = detectVideoLink('https://example.org/watch/movie-stream');
  assert.equal(external?.provider, 'external');
});

test('upgradeMediaItemPoster never injects YouTube URLs or thumbnails onto uploaded media', async () => {
  const { upgradeMediaItemPoster } = await import('./originalVideoCatalog.ts');
  for (const id of ['qpk-abc-123', 'user-xyz-456', 'media-def-789', 'auto-agasobanuye-1']) {
    const emptyUpload = upgradeMediaItemPoster({
      id,
      kind: 'trailer',
      title: 'GTA VI Uploaded Non-YT Test',
      subtitle: 'Test',
      category: 'Action',
      year: '2026',
      description: 'Uploaded from non-YouTube host',
      thumbnailUrl: '',
      mediaUrl: '',
      downloadUrl: '',
      creatorId: 'admin-kein',
      creatorName: 'Qpk',
      creatorAvatar: '',
      likes: 0,
      likedBy: [],
      reposts: 0,
      saves: 0,
      followers: [],
      comments: [],
      createdAt: Date.now(),
    });
    assert.equal(emptyUpload.mediaUrl, '');
    assert.equal(emptyUpload.thumbnailUrl, '');

    const nonYtUpload = upgradeMediaItemPoster({
      id,
      kind: 'trailer',
      title: 'Dune Non-YouTube Source',
      subtitle: 'Test',
      category: 'Sci-Fi',
      year: '2026',
      description: 'External player link',
      thumbnailUrl: '',
      mediaUrl: 'https://my-host.example/player/12345',
      embedUrl: 'https://my-host.example/embed/12345',
      downloadUrl: 'https://my-host.example/player/12345',
      streamType: 'embed',
      creatorId: 'qpk-owner',
      creatorName: 'Qpk',
      creatorAvatar: '',
      likes: 0,
      likedBy: [],
      reposts: 0,
      saves: 0,
      followers: [],
      comments: [],
      createdAt: Date.now(),
    });
    assert.equal(nonYtUpload.mediaUrl, 'https://my-host.example/player/12345');
    assert.equal(nonYtUpload.embedUrl, 'https://my-host.example/embed/12345');
    assert.equal(nonYtUpload.thumbnailUrl, '');
  }
});

test('detects direct MP4/MKV/query-param/bare-domain links and normalizes unlisted share links', async () => {
  const {
    extractUrlFromEmbedSnippet,
    getGoogleDriveResourceKey,
    isDirectVideoFilenameUrl,
    isLikelyEmbedPlayerUrl,
    needsLiveTranscodeByExtension,
  } = await import('./videoLinks.ts');

  assert.equal(isDirectVideoFilenameUrl('https://cdn.example.com/movie.mp4'), true);
  assert.equal(isDirectVideoFilenameUrl('https://cdn.example.com/movie.mp4?token=abc&sig=123#t=10'), true);
  assert.equal(isDirectVideoFilenameUrl('https://cdn.example.com/stream?file=episode1.mp4&dl=1'), true);
  assert.equal(isDirectVideoFilenameUrl('https://cdn.example.com/clip.mkv?v=2'), true);
  assert.equal(needsLiveTranscodeByExtension('https://cdn.example.com/clip.mkv?v=2'), true);
  assert.equal(needsLiveTranscodeByExtension('https://cdn.example.com/clip.mp4'), false);
  assert.equal(isLikelyEmbedPlayerUrl('https://player.example.com/video.mp4?token=1'), false);

  assert.equal(
    extractUrlFromEmbedSnippet('"cdn.example.com/videos/demo.mp4"'),
    'https://cdn.example.com/videos/demo.mp4'
  );
  assert.equal(
    extractUrlFromEmbedSnippet('//cdn.example.com/videos/demo.mp4'),
    'https://cdn.example.com/videos/demo.mp4'
  );

  const directQuery = detectVideoLink('https://files.example.org/get?file=sample.mp4&key=xyz');
  assert.equal(directQuery?.provider, 'direct');
  assert.equal(directQuery?.directStreamUrl, 'https://files.example.org/get?file=sample.mp4&key=xyz');

  const dbxScl = detectVideoLink('https://www.dropbox.com/scl/fi/abc123/film.mp4?rlkey=xyz789&dl=0');
  assert.equal(dbxScl?.provider, 'dropbox');
  assert.ok(dbxScl?.normalizedUrl.includes('dl.dropboxusercontent.com'));
  assert.ok(dbxScl?.normalizedUrl.includes('rlkey=xyz789'));
  assert.ok(dbxScl?.normalizedUrl.includes('raw=1'));

  const dbxOld = detectVideoLink('https://dl.dropbox.com/s/abc123/clip.mp4?dl=0');
  assert.equal(dbxOld?.provider, 'dropbox');
  assert.ok(dbxOld?.normalizedUrl.includes('dl.dropboxusercontent.com'));
  assert.ok(dbxOld?.normalizedUrl.includes('raw=1'));

  const gdriveRkUrl = 'https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQr&resourcekey=0-ABCDEF123';
  assert.equal(getGoogleDriveFileId(gdriveRkUrl), '1AbCdEfGhIjKlMnOpQr');
  assert.equal(getGoogleDriveResourceKey(gdriveRkUrl), '0-ABCDEF123');
  const gdriveRk = detectVideoLink(gdriveRkUrl);
  assert.equal(gdriveRk?.provider, 'gdrive');
  assert.ok(gdriveRk?.embedUrl?.includes('resourcekey=0-ABCDEF123'));
  assert.ok(getDirectDownloadUrl(gdriveRkUrl)?.includes('resourcekey=0-ABCDEF123'));

  const gitlab = detectVideoLink('https://gitlab.com/org/repo/-/blob/main/media/trailer.mp4');
  assert.equal(gitlab?.provider, 'direct');
  assert.equal(gitlab?.directStreamUrl, 'https://gitlab.com/org/repo/-/raw/main/media/trailer.mp4');

  const sp = detectVideoLink('https://company-my.sharepoint.com/:v:/g/personal/user/Eabc123');
  assert.equal(sp?.provider, 'direct');
  assert.ok(sp?.directStreamUrl?.includes('download=1'));

  assert.equal(inferMediaExtension('https://cdn.example.com/movie.mkv?token=1'), '.mkv');
});

test('senseMediaSource detects exact link source and restricts Google Drive sharing advice to Drive only', async () => {
  const { senseMediaSource } = await import('./videoLinks.ts');

  const ag = senseMediaSource(
    'https://media.agasobanuyenow.com/download/S01%20-%20EP01%20-%20Key%20to%20the%20Phoenix%20Heart%20-%20B%20The%20Great.mp4'
  );
  assert.equal(ag.kind, 'subdomain_cdn');
  assert.equal(ag.preferProxy, true);
  assert.equal(ag.refererHint, 'https://agasobanuyenow.com/');
  assert.equal(ag.isGoogleDrive, false);
  assert.equal(ag.playbackErrorHint.toLowerCase().includes('google drive'), false);
  assert.equal(ag.playbackErrorHint.toLowerCase().includes('anyone with the link'), false);

  const gd = senseMediaSource('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view');
  assert.equal(gd.kind, 'gdrive');
  assert.equal(gd.isGoogleDrive, true);
  assert.ok(gd.playbackErrorHint.includes('Anyone with the link'));

  const dbx = senseMediaSource('https://www.dropbox.com/scl/fi/abc123/film.mp4?rlkey=xyz&dl=0');
  assert.equal(dbx.kind, 'dropbox');
  assert.equal(dbx.preferProxy, true);
  assert.equal(dbx.isGoogleDrive, false);
  assert.equal(dbx.playbackErrorHint.toLowerCase().includes('google drive'), false);

  const direct = detectVideoLink(
    'https://media.agasobanuyenow.com/download/S01%20-%20EP01%20-%20Key%20to%20the%20Phoenix%20Heart%20-%20B%20The%20Great.mp4'
  );
  assert.equal(direct?.provider, 'direct');
  assert.equal(direct?.label, 'media.agasobanuyenow.com');
});


