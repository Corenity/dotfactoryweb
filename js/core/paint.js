// 다듬기 — 칸 색 바꾸기 · 채우기 · 쓴 색 모으기 · 되돌리기 기록입니다. 화면과 떼어 둡니다.
import { rotateNearest } from './rig-render.js';

export function blank(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function clone(img) {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export function getPixel(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

/** 칸 하나를 [r,g,b,a] 로 칠합니다. 바뀌었으면 true 입니다. */
export function setPixel(img, x, y, rgba) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return false;
  const i = (y * img.width + x) * 4;
  const d = img.data;
  // 투명 칸은 색 값도 0 으로 맞춰 같은 투명을 같은 값으로 둡니다.
  const v = rgba[3] === 0 ? [0, 0, 0, 0] : rgba;
  if (d[i] === v[0] && d[i + 1] === v[1] && d[i + 2] === v[2] && d[i + 3] === v[3]) return false;
  d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = v[3];
  return true;
}

function sameColor(d, i, c) {
  if (c[3] === 0) return d[i + 3] === 0;
  return d[i] === c[0] && d[i + 1] === c[1] && d[i + 2] === c[2] && d[i + 3] === c[3];
}

/** 누른 칸과 같은 색으로 4방향 이어진 칸을 모두 칠합니다. 칠한 칸 수를 돌려줍니다. */
export function floodFill(img, x, y, rgba) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return 0;
  const { width: w, height: h, data } = img;
  const target = getPixel(img, x, y);
  const fill = rgba[3] === 0 ? [0, 0, 0, 0] : rgba;
  if (sameColor(data, (y * w + x) * 4, fill)) return 0;
  const seen = new Uint8Array(w * h);
  const stack = [y * w + x];
  seen[y * w + x] = 1;
  let painted = 0;
  while (stack.length) {
    const p = stack.pop();
    const px = p % w, py = (p - px) / w;
    setPixel(img, px, py, fill);
    painted++;
    for (const [nx, ny] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (!seen[q] && sameColor(data, q * 4, target)) { seen[q] = 1; stack.push(q); }
    }
  }
  return painted;
}

/** 이어졌는지와 상관없이 그림 전체에서 rgba 와 똑같은 칸을 모두 투명하게 합니다. 바꾼 칸 수를 돌려줍니다. */
export function clearColor(img, rgba) {
  if (rgba[3] === 0) return 0;
  let cleared = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (!sameColor(img.data, i, rgba)) continue;
    img.data.fill(0, i, i + 4);
    cleared++;
  }
  return cleared;
}

/** PC 도트 공장이 배경으로 까는 초록입니다. 세 화면 모두 이 초록을 배경으로 깔아 보여 줍니다. */
export const KEY = [3, 192, 55, 255];
export const UNDO_LIMIT = 100;

/**
 * 불러온 그림의 배경 칸을 투명으로 바꾼 새 그림입니다. 화면 안의 그림은 늘 배경이 투명입니다.
 * 배경은 초록 KEY 와, 가장자리를 채운 색입니다. 지피티 등이 초록을 3,203,47 처럼 조금 다르게 칠해 오기 때문입니다.
 */
export function dropKey(img) {
  const out = clone(img);
  clearColor(out, KEY);
  const edge = edgeBackground(out);
  if (edge) clearColor(out, edge);
  return out;
}

/** 가장자리 칸에서 가장 많이 쓴 불투명 색입니다. 가장자리의 절반 이상을 차지할 때만 배경으로 보고, 아니면 null 입니다. */
export function edgeBackground(img) {
  const { width: w, height: h } = img;
  const counts = new Map();
  let total = 0;
  const count = (x, y) => {
    total++;
    const p = getPixel(img, x, y);
    if (!p[3]) return;
    const key = p.join(',');
    counts.set(key, (counts.get(key) || 0) + 1);
  };
  for (let x = 0; x < w; x++) { count(x, 0); if (h > 1) count(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { count(0, y); if (w > 1) count(w - 1, y); }
  let best = null, most = 0;
  for (const [key, n] of counts) if (n > most) { best = key; most = n; }
  return best && most * 2 >= total ? best.split(',').map(Number) : null;
}

/** 투명 칸을 배경 초록으로 채운 새 그림입니다. 초록 배경으로 내려받을 때 씁니다. */
export function fillKey(img) {
  const out = clone(img);
  for (let i = 0; i < out.data.length; i += 4) if (!out.data[i + 3]) out.data.set(KEY, i);
  return out;
}

/** 그림에 쓰인 불투명 색을 많이 쓴 순으로 돌려줍니다(#rrggbb). */
export function usedColors(img) {
  const counts = new Map();
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const hex = toHex([d[i], d[i + 1], d[i + 2]]);
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([hex]) => hex);
}

/** 내 색은 그림을 바꿔도 남는 색 목록입니다. 이만큼을 넘으면 가장 오래 전에 고른 색부터 밀려납니다. */
export const MY_COLORS_MAX = 16;

/** 고른 색을 내 색 맨 앞에 둔 새 목록입니다. 이미 있던 색은 맨 앞으로 옮깁니다. */
export function rememberColor(list, hex, max = MY_COLORS_MAX) {
  const h = String(hex).toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(h)) return list;
  return [h, ...list.filter(c => c !== h)].slice(0, max);
}

/** 화면 좌표(point: { x, y } 또는 { clientX, clientY })가 사각 영역(rect: DOMRect 또는 { left, top, right, bottom }) 안인지 판단합니다. */
export function isPointInside(point, rect) {
  if (!point || !rect) return false;
  const x = point.x ?? point.clientX;
  const y = point.y ?? point.clientY;
  if (x == null || y == null || typeof x !== 'number' || typeof y !== 'number' || Number.isNaN(x) || Number.isNaN(y)) return false;
  const left = rect.left ?? rect.x ?? 0;
  const top = rect.top ?? rect.y ?? 0;
  const right = rect.right ?? (left + (rect.width ?? 0));
  const bottom = rect.bottom ?? (top + (rect.height ?? 0));
  return x >= left && x <= right && y >= top && y <= bottom;
}

/** 끌어 놓은 위치가 대상 영역 안일 때만 그 색을 내 색 목록 맨 앞에 넣습니다. 밖이면 목록을 그대로 둡니다. */
export function dropColorToMine(list, hex, point, rect, max = MY_COLORS_MAX) {
  if (!isPointInside(point, rect)) return list;
  return rememberColor(list, hex, max);
}

export function forgetColor(list, hex) {
  const h = String(hex).toLowerCase();
  return list.filter(c => c !== h);
}

/** 저장소에서 읽은 값을 내 색 목록으로 고릅니다. 색이 아닌 값과 겹친 색은 버리고 순서는 지킵니다. */
export function cleanColors(value) {
  if (!Array.isArray(value)) return [];
  return value.reduceRight((list, hex) => rememberColor(list, hex), []);
}

export function toHex(rgb) {
  return '#' + rgb.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255, 255];
}

/** 그림 전체를 (dx, dy) 칸 옮긴 새 그림입니다. 크기는 그대로이고, 판 밖으로 나간 칸은 잘리고 빈 자리는 투명입니다. */
export function shiftPixels(img, dx, dy) {
  const out = blank(img.width, img.height);
  for (let y = 0; y < img.height; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= img.height) continue;
    for (let x = 0; x < img.width; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= img.width) continue;
      const s = (y * img.width + x) * 4, d = (ty * img.width + tx) * 4;
      for (let c = 0; c < 4; c++) out.data[d + c] = img.data[s + c];
    }
  }
  return out;
}

/** 그림 전체를 기준점(기본: 한가운데) 중심으로 degrees 만큼 최근접 회전한 새 그림입니다. 캔버스 크기는 그대로입니다. */
export function rotateImage(img, degrees, pivot = null) {
  const deg = Number(degrees);
  if (!Number.isFinite(deg) || deg === 0) return clone(img);
  const cx = Number.isFinite(pivot?.x) ? pivot.x : (img.width - 1) / 2;
  const cy = Number.isFinite(pivot?.y) ? pivot.y : (img.height - 1) / 2;
  return rotateNearest(img, cx, cy, deg);
}

/** 되돌리기 · 다시하기. 한 번의 붓질(손가락을 뗄 때까지)을 한 단계로 담습니다. */
export class History {
  constructor(limit = UNDO_LIMIT) { this.limit = limit; this.undoStack = []; this.redoStack = []; }
  /** 바꾸기 전 그림을 담습니다. */
  push(before) {
    this.undoStack.push(clone(before));
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }
  undo(current) {
    if (!this.undoStack.length) return null;
    this.redoStack.push(clone(current));
    return this.undoStack.pop();
  }
  redo(current) {
    if (!this.redoStack.length) return null;
    this.undoStack.push(clone(current));
    return this.redoStack.pop();
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}

/** 회전 각도를 -180~180 범위로 맞춥니다. 숫자가 아니면 null을 돌려줍니다. */
export function clampRotateAngle(degrees) {
  const n = Number(degrees);
  if (!Number.isFinite(n)) return null;
  return Math.max(-180, Math.min(180, n));
}

/** 편집 화면의 누적 회전 상태를 만듭니다. */
export function createRotateState() {
  return { angle: 0, baseImage: null, baseAngle: 0 };
}

/** 누적 회전 상태를 깊은 복사합니다. */
export function cloneRotateState(rot) {
  if (!rot) return createRotateState();
  return {
    angle: Number.isFinite(rot.angle) ? rot.angle : 0,
    baseImage: rot.baseImage ? clone(rot.baseImage) : null,
    baseAngle: Number.isFinite(rot.baseAngle) ? rot.baseAngle : 0,
  };
}

/** 회전이 아닌 편집이나 기준점 이동 뒤, 현재 각도는 유지하고 다음 회전의 기준 그림만 새로 잡게 비웁니다. */
export function invalidateRotateBase(rot) {
  const angle = Number.isFinite(rot?.angle) ? rot.angle : 0;
  return { angle, baseImage: null, baseAngle: angle };
}

/** 기준 그림과 기준 각도를 바탕으로 targetAngle에 맞는 회전 결과와 다음 상태를 계산합니다. */
export function previewRotate(rot, currentImage, targetAngle, pivot = null) {
  const nextAngle = clampRotateAngle(targetAngle);
  if (nextAngle === null || !currentImage) return null;
  const curAngle = Number.isFinite(rot?.angle) ? rot.angle : 0;
  const baseImage = rot?.baseImage ? clone(rot.baseImage) : clone(currentImage);
  const baseAngle = rot?.baseImage ? (Number.isFinite(rot.baseAngle) ? rot.baseAngle : 0) : curAngle;
  const nextImage = rotateImage(baseImage, nextAngle - baseAngle, pivot);
  return {
    image: nextImage,
    state: { angle: nextAngle, baseImage, baseAngle },
  };
}

/** 그림과 누적 회전 상태를 함께 담는 편집 되돌리기 · 다시하기입니다. */
export class PaintHistory {
  constructor(limit = UNDO_LIMIT) { this.limit = limit; this.undoStack = []; this.redoStack = []; }
  push(image, rot = null) {
    this.undoStack.push({ image: clone(image), rot: cloneRotateState(rot) });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }
  undo(currentImage, currentRot = null) {
    if (!this.undoStack.length) return null;
    this.redoStack.push({ image: clone(currentImage), rot: cloneRotateState(currentRot) });
    return this.undoStack.pop();
  }
  redo(currentImage, currentRot = null) {
    if (!this.redoStack.length) return null;
    this.undoStack.push({ image: clone(currentImage), rot: cloneRotateState(currentRot) });
    return this.redoStack.pop();
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}
