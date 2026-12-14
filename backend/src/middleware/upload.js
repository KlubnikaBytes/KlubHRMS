import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import env from '../config/env.js';
import { ValidationError } from '../utils/errors.js';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.txt',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

export function ensurePrivateSubdir(subdir) {
  const safeSubdir = String(subdir || 'misc').replace(/[^a-zA-Z0-9_-]/g, '');
  const fullDir = path.resolve(env.PRIVATE_STORAGE_DIR, safeSubdir);
  fs.mkdirSync(fullDir, { recursive: true });
  return fullDir;
}

export function createPrivateUpload(subdir, { maxFileSizeMB = 10 } = {}) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        const dir = ensurePrivateSubdir(subdir);
        cb(null, dir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const randomName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`;
      cb(null, randomName);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: maxFileSizeMB * 1024 * 1024,
      files: 5,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
        return cb(
          new ValidationError(
            `Unsupported file type '${file.originalname}'. Allowed: PDF, JPG, PNG, WEBP, TXT, DOC/DOCX, XLS/XLSX.`
          )
        );
      }
      return cb(null, true);
    },
  });
}

export function resolveSafePrivatePath(relativeStorageKey) {
  const baseDir = path.resolve(env.PRIVATE_STORAGE_DIR);
  const resolved = path.resolve(baseDir, String(relativeStorageKey || ''));
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    throw new ValidationError('Invalid private storage path');
  }
  return resolved;
}
