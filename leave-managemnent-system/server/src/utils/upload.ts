import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env';
import { AppError } from './AppError';

const MAX_DOCUMENT_BYTES = Math.floor(env.MAX_DOCUMENT_SIZE_MB * 1024 * 1024);

export const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype !== 'application/pdf' || ext !== '.pdf') {
      callback(new AppError(400, 'Only PDF documents (.pdf) are allowed'));
      return;
    }
    callback(null, true);
  },
});

export interface UploadedImageKitFile {
  fileId: string;
  url: string;
}

export async function uploadPdfToImageKit(
  file: Express.Multer.File,
): Promise<UploadedImageKitFile> {
  const ext = path.extname(file.originalname).toLowerCase();
  if (file.mimetype !== 'application/pdf' || ext !== '.pdf') {
    throw new AppError(400, 'Only PDF documents (.pdf) are allowed');
  }

  const header = file.buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new AppError(400, 'Uploaded file is not a valid PDF document');
  }

  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new AppError(
      400,
      `Document exceeds maximum allowed size of ${env.MAX_DOCUMENT_SIZE_MB} MB`,
    );
  }

  if (env.NODE_ENV === 'test' && process.env.IMAGEKIT_LIVE_TEST !== 'true') {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    return {
      fileId: `test-file-${Date.now()}`,
      url: `https://ik.imagekit.io/test/leave-documents/${Date.now()}-${safeName}`,
    };
  }

  if (!env.IMAGEKIT_PRIVATE_KEY) {
    throw new AppError(500, 'ImageKit upload credentials are not configured');
  }

  const safeBaseName = path.basename(file.originalname, '.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = `${Date.now()}-${safeBaseName || 'document'}.pdf`;

  const formData = new FormData();
  formData.append('file', `data:application/pdf;base64,${file.buffer.toString('base64')}`);
  formData.append('fileName', fileName);
  formData.append('folder', '/leave-documents');
  formData.append('useUniqueFileName', 'true');

  const authToken = Buffer.from(`${env.IMAGEKIT_PRIVATE_KEY}:`).toString('base64');

  const response = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authToken}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new AppError(502, `Failed to upload document to ImageKit: ${errText}`);
  }

  const payload = (await response.json()) as { fileId?: string; url?: string };
  if (!payload.url || !payload.fileId) {
    throw new AppError(502, 'ImageKit upload returned an incomplete response');
  }

  return {
    fileId: payload.fileId,
    url: payload.url,
  };
}
