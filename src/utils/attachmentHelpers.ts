import type { AssistantAttachment, AssistantAttachmentKind } from '../types';

export const MAX_ASSISTANT_ATTACHMENTS = 4;
export const MAX_BINARY_ATTACHMENT_BYTES = 6 * 1024 * 1024; // 6 MB
export const MAX_TEXT_ATTACHMENT_CHARS = 48_000;

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.sql',
  '.md',
  '.txt',
  '.css',
  '.scss',
  '.html',
  '.xml',
  '.yml',
  '.yaml',
  '.csv',
  '.sh',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.swift',
  '.c',
  '.cpp',
  '.h',
  '.toml',
  '.ini',
  '.env',
]);

export const ATTACHMENT_FILE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf,.ts,.tsx,.js,.jsx,.py,.json,.sql,.md,.txt,.css,.html,.yml,.yaml,.csv,.go,.rs,.java,.sh';

export function classifyAttachmentFile(
  fileName: string,
  mimeType: string
): { kind: AssistantAttachmentKind; normalizedMime: string } | null {
  const lowerMime = (mimeType || '').trim().toLowerCase();
  if (ALLOWED_IMAGE_MIMES.has(lowerMime)) {
    return { kind: 'image', normalizedMime: lowerMime };
  }
  if (lowerMime === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
    return { kind: 'pdf', normalizedMime: 'application/pdf' };
  }
  const lowerName = fileName.trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  if (
    ALLOWED_TEXT_EXTENSIONS.has(ext) ||
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/javascript' ||
    lowerMime === 'application/xml'
  ) {
    return { kind: 'text', normalizedMime: lowerMime || 'text/plain' };
  }
  return null;
}

export function formatAttachmentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '0 B';
  if (sizeBytes < 1024) return `${Math.round(sizeBytes)} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function stripBase64DataPrefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx > 0) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

export interface MultimodalContentPart {
  type: 'text' | 'image' | 'document';
  text?: string;
  mime_type?: string;
  data?: string;
}

export function buildMultimodalInteractionInput(
  promptText: string,
  attachments: AssistantAttachment[] | undefined
): {
  input: string | Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string }
  >;
  imageCount: number;
  pdfCount: number;
  textAttachmentCount: number;
  estimatedExtraChars: number;
} {
  const list = Array.isArray(attachments) ? attachments.slice(0, MAX_ASSISTANT_ATTACHMENTS) : [];
  if (list.length === 0) {
    return {
      input: promptText,
      imageCount: 0,
      pdfCount: 0,
      textAttachmentCount: 0,
      estimatedExtraChars: 0,
    };
  }

  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string }
  > = [];
  const textSnippets: string[] = [];
  let imageCount = 0;
  let pdfCount = 0;
  let textAttachmentCount = 0;
  let estimatedExtraChars = 0;

  for (const att of list) {
    if (att.kind === 'image' && att.dataBase64 && ALLOWED_IMAGE_MIMES.has(att.mimeType.toLowerCase())) {
      const clean = stripBase64DataPrefix(att.dataBase64);
      if (clean.length > 0 && clean.length <= 9_000_000) {
        parts.push({
          type: 'image',
          mime_type: att.mimeType.toLowerCase(),
          data: clean,
        });
        imageCount += 1;
      }
    } else if (att.kind === 'pdf' && att.dataBase64) {
      const clean = stripBase64DataPrefix(att.dataBase64);
      if (clean.length > 0 && clean.length <= 9_000_000) {
        parts.push({
          type: 'document',
          mime_type: 'application/pdf',
          data: clean,
        });
        pdfCount += 1;
        estimatedExtraChars += 1200;
      }
    } else if (att.kind === 'text' && typeof att.textContent === 'string' && att.textContent.trim()) {
      const safeText = att.textContent.slice(0, MAX_TEXT_ATTACHMENT_CHARS);
      textSnippets.push(`--- Ekli Dosya: ${att.name} ---\n${safeText}`);
      textAttachmentCount += 1;
      estimatedExtraChars += safeText.length;
    }
  }

  const combinedText = textSnippets.length
    ? `${promptText}\n\n${textSnippets.join('\n\n')}`
    : promptText;

  if (parts.length === 0) {
    return {
      input: combinedText,
      imageCount,
      pdfCount,
      textAttachmentCount,
      estimatedExtraChars,
    };
  }

  parts.push({ type: 'text', text: combinedText });

  return {
    input: parts,
    imageCount,
    pdfCount,
    textAttachmentCount,
    estimatedExtraChars,
  };
}

export interface ClientAttachmentDraft extends AssistantAttachment {
  previewDataUrl?: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export async function readFilesToAttachments(
  files: FileList | File[],
  existingCount = 0
): Promise<{ attachments: ClientAttachmentDraft[]; errors: string[] }> {
  const list = Array.from(files);
  const attachments: ClientAttachmentDraft[] = [];
  const errors: string[] = [];

  for (const file of list) {
    if (existingCount + attachments.length >= MAX_ASSISTANT_ATTACHMENTS) {
      errors.push(`En fazla ${MAX_ASSISTANT_ATTACHMENTS} dosya ekleyebilirsiniz.`);
      break;
    }

    const classified = classifyAttachmentFile(file.name || 'ekran-goruntusu.png', file.type);
    if (!classified) {
      errors.push(`"${file.name}" desteklenmiyor. Görsel (PNG/JPG/WebP), PDF veya kod/metin dosyası seçin.`);
      continue;
    }

    if (file.size > MAX_BINARY_ATTACHMENT_BYTES) {
      errors.push(`"${file.name}" 6 MB sınırını aşıyor.`);
      continue;
    }

    const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      if (classified.kind === 'text') {
        const rawText = await file.text();
        attachments.push({
          id,
          name: file.name || 'kod.txt',
          mimeType: classified.normalizedMime,
          kind: 'text',
          sizeBytes: file.size,
          textContent: rawText.slice(0, MAX_TEXT_ATTACHMENT_CHARS),
        });
      } else {
        const dataUrl = await readFileAsDataUrl(file);
        const base64 = stripBase64DataPrefix(dataUrl);
        attachments.push({
          id,
          name: file.name || (classified.kind === 'image' ? 'ekran-goruntusu.png' : 'belge.pdf'),
          mimeType: classified.normalizedMime,
          kind: classified.kind,
          sizeBytes: file.size,
          dataBase64: base64,
          previewDataUrl: classified.kind === 'image' ? dataUrl : undefined,
        });
      }
    } catch {
      errors.push(`"${file.name}" okunurken bir hata oluştu.`);
    }
  }

  return { attachments, errors };
}
