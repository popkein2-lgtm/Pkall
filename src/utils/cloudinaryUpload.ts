import type { PublicRuntimeConfig } from '../types/pkall.ts';

export async function uploadFileToCloudinary(
  file: File,
  resourceType: 'image' | 'video',
  runtimeConfig?: Pick<PublicRuntimeConfig, 'cloudinaryCloudName' | 'cloudinaryUploadPreset'> | null,
  folderOverride?: string
): Promise<string> {
  const cloudName = runtimeConfig?.cloudinaryCloudName?.trim() || 'memtnatf';
  const preset = runtimeConfig?.cloudinaryUploadPreset?.trim() || 'Popkein';

  const form = new FormData();
  form.append('file', file);
  form.append('upload_preset', preset);
  form.append(
    'folder',
    folderOverride || (resourceType === 'image' ? 'pkall-market' : 'pkall-media')
  );

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    { method: 'POST', body: form }
  );
  if (!res.ok) {
    throw new Error(
      resourceType === 'video'
        ? 'Video upload failed. Check your connection or paste a direct HTTPS video URL.'
        : 'Photo upload failed. Please try another image.'
    );
  }
  const data = (await res.json()) as { secure_url?: string };
  if (!data.secure_url || !data.secure_url.startsWith('https://')) {
    throw new Error('Upload could not finish. Please try again.');
  }
  return data.secure_url;
}

export async function uploadDataUrlToCloudinary(
  dataUrl: string,
  resourceType: 'image' | 'video',
  runtimeConfig?: Pick<PublicRuntimeConfig, 'cloudinaryCloudName' | 'cloudinaryUploadPreset'> | null,
  folderOverride = 'pkall-covers'
): Promise<string> {
  const cleaned = (dataUrl || '').trim();
  if (!cleaned.startsWith('data:')) return cleaned;
  const response = await fetch(cleaned);
  const blob = await response.blob();
  const ext = blob.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || (resourceType === 'image' ? 'png' : 'mp4');
  const file = new File([blob], `pkall-upload-${Date.now()}.${ext}`, {
    type: blob.type || (resourceType === 'image' ? 'image/png' : 'video/mp4'),
  });
  return uploadFileToCloudinary(file, resourceType, runtimeConfig, folderOverride);
}

