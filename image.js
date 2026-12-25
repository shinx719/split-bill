// Обработка серого изображения (по байту на пиксель), без DOM.

// Самое большое светлое пятно на фото — это чек. Возвращает [x, y, ширина, высота].
export function findPaper(gray, w, h) {
  const level = otsu(gray);
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let best = [0, 0, w, h];
  let bestSize = 0;
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || gray[start] <= level) continue;
    let size = 0;
    let depth = 0;
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    const visit = (i) => {
      if (seen[i] || gray[i] <= level) return;
      seen[i] = 1;
      stack[depth++] = i;
    };
    visit(start);
    while (depth) {
      const i = stack[--depth];
      const x = i % w;
      const y = (i - x) / w;
      size++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (size > bestSize) {
      bestSize = size;
      best = [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
    }
  }
  // Крошечное пятно — это блик, а не чек: тогда читаем фото целиком.
  return best[2] * best[3] < w * h * 0.08 ? [0, 0, w, h] : best;
}

// Порог, лучше всего разделяющий светлое и тёмное.
function otsu(gray) {
  const histogram = new Array(256).fill(0);
  for (const value of gray) histogram[value]++;
  const sum = histogram.reduce((acc, count, value) => acc + count * value, 0);
  let darkCount = 0;
  let darkSum = 0;
  let best = -1;
  let level = 128;
  for (let value = 0; value < 256; value++) {
    darkCount += histogram[value];
    darkSum += histogram[value] * value;
    const lightCount = gray.length - darkCount;
    if (!darkCount || !lightCount) continue;
    const spread = darkCount * lightCount * (darkSum / darkCount - (sum - darkSum) / lightCount) ** 2;
    if (spread > best) {
      best = spread;
      level = value;
    }
  }
  return level;
}

// Делит каждый пиксель на среднее вокруг него: тени и заломы исчезают, буквы остаются.
export function removeShadows(gray, w, h, radius = 40) {
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const left = Math.max(0, x - radius);
      const right = Math.min(w, x + radius + 1);
      const total = integral[bottom * stride + right] - integral[top * stride + right]
        - integral[bottom * stride + left] + integral[top * stride + left];
      const mean = total / ((right - left) * (bottom - top)) || 1;
      out[y * w + x] = ((gray[y * w + x] / mean - 0.55) * 255) / 0.4;
    }
  }
  return out;
}

// Наклон строк: при верном наклоне тёмные пиксели собираются в самые чёткие полосы.
export function findSlope(gray, w, h, top, bottom) {
  const points = [];
  for (let y = top; y < bottom; y++) {
    for (let x = Math.round(w * 0.08); x < w * 0.92; x += 3) {
      if (gray[y * w + x] <= 145) points.push(x - w / 2, y - top);
    }
  }
  const rows = new Int32Array(bottom - top);
  let best = -1;
  let slope = 0;
  for (let step = -60; step <= 60; step++) {
    const candidate = step / 400;
    rows.fill(0);
    for (let i = 0; i < points.length; i += 2) {
      const row = Math.round(points[i + 1] - candidate * points[i]);
      if (row >= 0 && row < rows.length) rows[row]++;
    }
    let sharpness = 0;
    for (let i = 1; i < rows.length; i++) sharpness += (rows[i] - rows[i - 1]) ** 2;
    if (sharpness > best) {
      best = sharpness;
      slope = candidate;
    }
  }
  return slope;
}

// Чек часто изогнут: названия слева ровные, а цены справа уехали вверх или вниз.
// Ищем сдвиг, при котором строки левой и правой части совпадают лучше всего.
export function findColumnSlope(gray, w, h) {
  const profile = (from, to) => {
    const rows = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      for (let x = Math.round(w * from); x < w * to; x++) if (gray[y * w + x] <= 145) rows[y]++;
    }
    const mean = rows.reduce((a, b) => a + b, 0) / h;
    const spread = Math.sqrt(rows.reduce((a, b) => a + (b - mean) ** 2, 0) / h) || 1;
    // Крупное «Итого» не должно перевешивать обычные строки.
    return rows.map((value) => Math.min(1.5, (value - mean) / spread));
  };
  const left = profile(0.02, 0.35);
  const right = profile(0.65, 0.98);
  const distance = w * 0.63;
  const reach = Math.round(distance * 0.05);
  let best = -Infinity;
  let shift = 0;
  for (let candidate = -reach; candidate <= reach; candidate++) {
    let match = 0;
    for (let y = reach; y < h - reach; y++) match += left[y] * right[y + candidate];
    if (match > best) {
      best = match;
      shift = candidate;
    }
  }
  return shift / distance;
}

export function straighten(gray, w, h, slope) {
  const out = new Uint8ClampedArray(w * h).fill(255);
  for (let x = 0; x < w; x++) {
    const shift = slope * (x - w / 2);
    for (let y = 0; y < h; y++) {
      const from = Math.floor(y + shift);
      const part = y + shift - from;
      if (from < 0 || from + 1 >= h) continue;
      out[y * w + x] = gray[from * w + x] * (1 - part) + gray[(from + 1) * w + x] * part;
    }
  }
  return out;
}

export function crop(gray, w, [x0, y0, x1, y1]) {
  const width = x1 - x0;
  const out = new Uint8ClampedArray(width * (y1 - y0));
  for (let y = y0; y < y1; y++) out.set(gray.subarray(y * w + x0, y * w + x1), (y - y0) * width);
  return out;
}
