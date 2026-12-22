/** Allow-listed chat file types → stored extension. Nothing a browser would execute (no HTML/SVG). */
const MB = 1024 * 1024;

export type ChatFileKind = 'image' | 'video' | 'audio' | 'document';

const TYPES: Record<ChatFileKind, Record<string, string>> = {
  image: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' },
  video: { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' },
  audio: {
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3',
    'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
  },
  document: {
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'image/vnd.dwg': 'dwg',
    'image/vnd.dxf': 'dxf',
  },
};

export const CHAT_MAX_BYTES: Record<ChatFileKind, number> = {
  image: 15 * MB,
  video: 50 * MB,
  audio: 20 * MB,
  document: 25 * MB,
};

/** Strip parameters: MediaRecorder reports e.g. `audio/webm;codecs=opus`. */
export function baseType(contentType: string): string {
  return contentType.split(';')[0].trim().toLowerCase();
}

export function classifyChatFile(contentType: string): { kind: ChatFileKind; ext: string; type: string } | null {
  const type = baseType(contentType);
  for (const kind of Object.keys(TYPES) as ChatFileKind[]) {
    if (Object.prototype.hasOwnProperty.call(TYPES[kind], type)) return { kind, ext: TYPES[kind][type], type };
  }
  return null;
}
