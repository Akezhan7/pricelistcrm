const { createHash, randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const multer = require('multer');
const { removeUploadedFile, uploadsDir } = require('./upload');
const { portalError } = require('../services/supplierPortalService');

const extensions = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (_req, file, done) => done(null, 'supplier-response-' + randomUUID() + '.' + extensions.get(file.mimetype)),
  }),
  fileFilter: (_req, file, done) => done(extensions.has(file.mimetype)
    ? null : portalError(400, 'Загрузите фото в формате JPEG, PNG или WebP'), extensions.has(file.mimetype)),
  limits: { fileSize: 5 * 1024 * 1024, files: 20, fields: 1, fieldSize: 256 * 1024 },
}).array('photos', 20);

function uploadSupplierResponsePhotos(req, res, next) {
  upload(req, res, (error) => {
    if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Размер фотографии не должен превышать 5 МБ'
        : 'Проверьте список приложенных фотографий';
      return res.status(400).json({ success: false, message });
    }
    if (error) return next(error);
    next();
  });
}

function matchesImageType(bytes, extension) {
  switch (extension) {
    case 'jpg': return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    case 'png': return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    case 'webp': return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    default: return false;
  }
}

async function readSupplierResponseWithPhotos(req) {
  const photos = new Map();
  if (!req.is('multipart/form-data')) return { payload: req.body, photos };

  let payload;
  try {
    payload = JSON.parse(req.body.payload);
  } catch {
    throw portalError(400, 'Не удалось прочитать ответ поставщика');
  }
  const files = req.files || [];
  const ids = payload?.photoItemIds;
  if (!Array.isArray(ids) || ids.length !== files.length || new Set(ids).size !== ids.length
    || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw portalError(400, 'Выберите позиции для фотографий');
  }

  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const bytes = await readFile(file.path);
    if (!matchesImageType(bytes, extensions.get(file.mimetype))) {
      throw portalError(400, 'Файл не соответствует формату фотографии');
    }
    photos.set(ids[index], {
      url: '/uploads/' + file.filename,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  return { payload, photos };
}

function discardUnattachedSupplierPhotos(files, response) {
  const savedUrls = new Set((response || []).map((row) => row.replacementPhoto?.url));
  for (const file of files || []) {
    if (!savedUrls.has('/uploads/' + file.filename)) removeUploadedFile(file);
  }
}

module.exports = { uploadSupplierResponsePhotos, readSupplierResponseWithPhotos, discardUnattachedSupplierPhotos };
