import { supabase } from './supabase'

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
export const MAX_SHOTS = 6
export const ACCEPT = Object.keys(TYPES).join(',')

export function checkImage(f: File, maxMb = 5): string | null {
  if (!TYPES[f.type]) return `${f.name}: use PNG, JPG, WebP or GIF`
  return f.size > maxMb * 1048576 ? `${f.name}: larger than ${maxMb} MB` : null
}
/** Uploads into the member's own folder, which is what the storage policies require. */
export async function uploadImages(bucket: 'screenshots' | 'avatars', uid: string, files: File[]) {
  const paths: string[] = []
  for (const f of files) {
    const path = `${uid}/${crypto.randomUUID()}.${TYPES[f.type]}`
    const { error } = await supabase.storage.from(bucket).upload(path, f, { contentType: f.type })
    if (error) { await removeImages(bucket, paths); throw new Error(`Upload failed: ${error.message}`) }
    paths.push(path)
  }
  return paths
}
export const removeImages = async (bucket: 'screenshots' | 'avatars', paths: string[]) => {
  if (paths.length) await supabase.storage.from(bucket).remove(paths)
}
