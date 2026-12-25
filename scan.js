// Фото чека -> позиции. Всё считается на устройстве, фото никуда не отправляется.
import { findPaper, removeShadows, findSlope, findColumnSlope, straighten, crop } from './image.js';
import { parseReceipt, mergeReadings } from './receipt.js';

const WIDTH = 1500; // при такой ширине чека буквы достаточно крупные для Tesseract
const MAX_HEIGHT = 5000;
const FIRST_SCALE = 0.7; // первый проход мельче: так он быстрее, а его чаще всего хватает
const vendor = (path) => new URL(`vendor/tesseract/${path}`, import.meta.url).href;

export async function scanReceipt(file, { signal, onStatus }) {
  onStatus('Готовлю фото');
  const page = await preparePage(file);
  signal.throwIfAborted();

  onStatus('Загружаю распознавание');
  const { default: Tesseract } = await import('./vendor/tesseract/tesseract.esm.min.js');
  const worker = await Tesseract.createWorker('rus', Tesseract.OEM.LSTM_ONLY, {
    workerPath: vendor('worker.min.js'),
    corePath: vendor('core'),
    langPath: vendor('lang'),
    workerBlobURL: false, // иначе service worker не увидит запросы модуля
    cacheMethod: 'none', // файлы хранит наш service worker
  });
  const stop = () => worker.terminate();
  signal.addEventListener('abort', stop);
  try {
    signal.throwIfAborted();
    await worker.setParameters({
      preserve_interword_spaces: '1',
      tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
      user_defined_dpi: '300',
    });
    onStatus('Читаю чек');
    return await untilAborted(read(worker, page, onStatus), signal);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}

// После остановки модуль не отвечает на начатую работу, поэтому ждать его нельзя.
function untilAborted(promise, signal) {
  return Promise.race([
    promise,
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  ]);
}

async function preparePage(file) {
  const photo = await createImageBitmap(file);
  try {
    const previewWidth = 360;
    const previewHeight = Math.max(1, Math.round((photo.height * previewWidth) / photo.width));
    const preview = grayPixels(photo, [0, 0, photo.width, photo.height], previewWidth, previewHeight);
    const scale = photo.width / previewWidth;
    const [x, y, w, h] = findPaper(preview, previewWidth, previewHeight).map((value) => value * scale);

    const height = Math.min(MAX_HEIGHT, Math.round((h * WIDTH) / w));
    const flat = removeShadows(grayPixels(photo, [x, y, w, h], WIDTH, height), WIDTH, height);
    const slope = findSlope(flat, WIDTH, height, Math.round(height * 0.1), Math.round(height * 0.55));
    return { pixels: straighten(flat, WIDTH, height, slope), height };
  } finally {
    photo.close();
  }
}

function grayPixels(photo, [x, y, w, h], width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo, x, y, w, h, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  return gray;
}

async function read(worker, { pixels, height }, onStatus) {
  // Внизу чека реквизиты и QR-код, они только мешают. Но у длинного чека
  // позиции могут дойти и до низа.
  let bottom = Math.round(height * 0.7);
  let data = await recognize(worker, pixels.subarray(0, WIDTH * bottom), WIDTH, bottom, FIRST_SCALE);
  let best = parseReceipt(data.text);
  if (best.total === null) {
    bottom = height;
    data = await recognize(worker, pixels, WIDTH, bottom, FIRST_SCALE);
    best = parseReceipt(data.text);
  }
  const readings = [best];
  best = mergeReadings(readings);
  if (best.verified) return best;

  const area = findTable(data, bottom);
  if (!area) return best;
  onStatus('Перечитываю таблицу');
  const width = area[2] - area[0];
  const tableHeight = area[3] - area[1];
  const table = crop(pixels, WIDTH, area);
  const slope = findColumnSlope(table, width, tableHeight);
  // Верх чека бывает изогнут иначе, чем низ, поэтому выравниваем и по нему.
  const topHeight = Math.round(tableHeight * 0.45);
  const topSlope = findColumnSlope(table.subarray(0, width * topHeight), width, topHeight);
  const rowSlope = findSlope(table, width, tableHeight, 0, tableHeight);
  for (const [tilt, scale] of [[slope, 0.7], [topSlope, 0.7], [topSlope, 1], [(slope + rowSlope) / 2, 0.85]]) {
    const attempt = straighten(table, width, tableHeight, tilt);
    const { text } = await recognize(worker, attempt, width, tableHeight, scale);
    readings.push(parseReceipt(text));
    best = mergeReadings(readings);
    if (best.verified) break;
  }
  return best;
}

async function recognize(worker, pixels, width, height, scale = 1) {
  const image = new ImageData(width, height);
  for (let i = 0; i < pixels.length; i++) {
    image.data[i * 4] = pixels[i];
    image.data[i * 4 + 1] = pixels[i];
    image.data[i * 4 + 2] = pixels[i];
    image.data[i * 4 + 3] = 255;
  }
  const source = Object.assign(document.createElement('canvas'), { width, height });
  source.getContext('2d').putImageData(image, 0, 0);

  const margin = 20;
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(width * scale) + margin * 2,
    height: Math.round(height * scale) + margin * 2,
  });
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, margin, margin, width * scale, height * scale);
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));
  // Координаты возвращаем в пикселях исходного изображения.
  const back = (value) => Math.round((value - margin) / scale);
  const box = ({ x0, y0, x1, y1 }) => ({ x0: back(x0), y0: back(y0), x1: back(x1), y1: back(y1) });
  return {
    text: data.text,
    lines: lines.map((line) => ({
      text: line.text,
      ...box(line.bbox),
      words: line.words.map((word) => ({ text: word.text, ...box(word.bbox) })),
    })),
  };
}

// Границы таблицы: от шапки «Наименование … Сумма» до строк с итогом.
function findTable({ lines }, height) {
  const totalLine = lines.find((line) => /Всего|безналич|Итого/i.test(line.text));
  if (!totalLine) return null;
  const header = lines.find((line) => /именован|Кол\S*\s+Цен|Цена/i.test(line.text));
  const nameWord = header?.words.find((word) => /именован/i.test(word.text));
  const sumWord = header?.words.find((word) => /^Су/i.test(word.text));
  const area = [
    nameWord ? nameWord.x0 - 40 : 0,
    header ? header.y0 - 60 : totalLine.y0 - 500,
    sumWord ? sumWord.x1 + 45 : WIDTH,
    totalLine.y1 + 130,
  ];
  const [x0, y0] = [Math.max(0, area[0]), Math.max(0, area[1])];
  const [x1, y1] = [Math.min(WIDTH, area[2]), Math.min(height, area[3])];
  return x1 - x0 > 200 && y1 - y0 > 100 ? [x0, y0, x1, y1] : null;
}
