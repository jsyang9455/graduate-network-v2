'use strict';

/**
 * REQ-DOC-001 — 상담일지 / 상담대장 / 기업체방문조사카드 공통 표형 PDF 레이아웃.
 *
 * - 테두리 표 + 연한 파랑 헤더 셀(#DCE9F7), 세로 병합(rowSpan)/가로 병합(colSpan)
 * - 체크박스는 폰트 글리프(☐☑)가 한글 폰트에 없으므로 **벡터**로 그린다
 * - 사진칸(최대 4칸), 머리글 제목, 바닥글(쪽 n/N), 워터마크
 * - pdf.js(createPdfBuffer / 한글 폰트 임베드) 위에 구축
 */

const { createPdfBuffer } = require('./pdf');

const TOKENS = Object.freeze({
  HEAD_BG: '#DCE9F7',
  BORDER: '#222222',
  TEXT: '#111827',
  MUTED: '#64748b',
  TITLE: '#0f2b4c',
  BODY_SIZE: 9,
  TITLE_SIZE: 17,
  PAD: 3,
  LINE_W: 0.7,
  CHECK_SIZE: 8,
  LINE_GAP: 1.5,
  MIN_ROW_H: 18,
  MAX_PHOTOS: 4,
});

// ── cell helpers ─────────────────────────────────────────────
/** 헤더(연한 파랑) 셀 */
function H(text, o = {}) {
  return { text, head: true, align: 'center', valign: 'middle', bold: true, ...o };
}
/** 본문 텍스트 셀 */
function T(text, o = {}) {
  return { text: text == null ? '' : String(text), ...o };
}
/** 체크박스 목록 셀. items: [{label, checked, plain?}] */
function C(items, o = {}) {
  return { checks: items, valign: 'middle', ...o };
}
/** 사진칸 셀. buffers: Buffer|null 배열(최대 4) */
function P(buffers, o = {}) {
  return { photos: buffers, minH: 96, ...o };
}

function checkItems(options, selected) {
  const set = new Set(Array.isArray(selected) ? selected.map(String) : (selected != null && selected !== '' ? [String(selected)] : []));
  return options.map((opt) => {
    const value = typeof opt === 'string' ? opt : opt.value;
    const label = typeof opt === 'string' ? opt : opt.label;
    return { label, checked: set.has(String(value)) };
  });
}

// ── primitive drawing ────────────────────────────────────────
function checkBox(doc, x, y, size, checked) {
  doc.save();
  doc.lineWidth(0.7).strokeColor(TOKENS.BORDER).rect(x, y, size, size).stroke();
  if (checked) {
    doc.lineWidth(1.3).strokeColor('#111827')
      .moveTo(x + size * 0.18, y + size * 0.52)
      .lineTo(x + size * 0.42, y + size * 0.78)
      .lineTo(x + size * 0.86, y + size * 0.18)
      .stroke();
  }
  doc.restore();
}

function contentBox(doc) {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  return { left, right, width: right - left, top: doc.page.margins.top, bottom: doc.page.height - doc.page.margins.bottom };
}

function layoutChecks(doc, fonts, items, inner, size) {
  doc.font(fonts.regular).fontSize(size);
  // 소형 글꼴(취업상담카드 1쪽 압축)일 때 체크·간격 축소
  const compact = size <= 7.5;
  const box = compact ? Math.max(6, TOKENS.CHECK_SIZE - 2) : TOKENS.CHECK_SIZE;
  const gap = compact ? 2 : 3;
  const sep = compact ? 5 : 9;
  const lineH = Math.max(size + (compact ? 2 : 4), box + (compact ? 2 : 3));
  const lines = [[]];
  let x = 0;
  for (const it of items || []) {
    const label = String(it.label == null ? '' : it.label);
    const lw = doc.widthOfString(label);
    const w = (it.plain ? 0 : box + gap) + lw;
    if (x > 0 && x + w > inner) {
      lines.push([]);
      x = 0;
    }
    lines[lines.length - 1].push({ it, label, x, w });
    x += w + sep;
  }
  return { lines, lineH, height: lines.length * lineH, checkSize: box, gap };
}

function cellText(cell) {
  if (cell.text == null || cell.text === '') return '';
  const s = String(cell.text);
  return cell.stack ? s.split('').join('\n') : s;
}

function measureCell(doc, fonts, cell, w, baseSize) {
  const pad = baseSize <= 7.5 ? 2 : TOKENS.PAD;
  const inner = Math.max(w - pad * 2, 4);
  const size = cell.size || baseSize;
  let h = 0;
  if (cell.photos) {
    h = cell.minH || 96;
    return Math.max(h, cell.minH || 0);
  }
  const text = cellText(cell);
  if (text) {
    doc.font(cell.bold || cell.head ? fonts.bold : fonts.regular).fontSize(size);
    h += doc.heightOfString(text, { width: inner, lineGap: TOKENS.LINE_GAP });
  }
  if (cell.checks) {
    h += layoutChecks(doc, fonts, cell.checks, inner, size).height;
  }
  return Math.max(h + pad * 2, cell.minH || 0);
}

function drawCell(doc, fonts, p, x, y, w, h, baseSize, trace) {
  const { cell } = p;
  const size = cell.size || baseSize;
  const pad = size <= 7.5 ? 2 : TOKENS.PAD;
  const fill = cell.fill || (cell.head ? TOKENS.HEAD_BG : null);

  doc.save();
  if (fill) {
    doc.fillColor(fill).rect(x, y, w, h).fill();
  }
  doc.lineWidth(TOKENS.LINE_W).strokeColor(TOKENS.BORDER).rect(x, y, w, h).stroke();
  doc.restore();

  const inner = Math.max(w - pad * 2, 4);
  const align = cell.align || 'left';

  if (cell.photos) {
    const slots = Math.min(TOKENS.MAX_PHOTOS, Math.max(cell.photos.length, cell.slots || TOKENS.MAX_PHOTOS));
    const sw = w / slots;
    for (let i = 0; i < slots; i += 1) {
      const sx = x + sw * i;
      if (i > 0) {
        doc.save();
        doc.lineWidth(TOKENS.LINE_W).strokeColor(TOKENS.BORDER).moveTo(sx, y).lineTo(sx, y + h).stroke();
        doc.restore();
      }
      const buf = cell.photos[i];
      let drawn = false;
      if (buf) {
        try {
          doc.image(buf, sx + 2, y + 2, { fit: [sw - 4, h - 4], align: 'center', valign: 'center' });
          drawn = true;
        } catch (_) { /* unsupported image → leave empty slot */ }
      }
      if (!drawn) {
        doc.font(fonts.regular).fontSize(8).fillColor(TOKENS.MUTED)
          .text(`사진 ${i + 1}`, sx, y + h / 2 - 5, { width: sw, height: 12, align: 'center' });
      }
      if (trace) trace.push({ type: 'photo', slot: i + 1, filled: drawn });
    }
    doc.fillColor(TOKENS.TEXT);
    return;
  }

  let cursorY = y + pad;
  const font = cell.bold || cell.head ? fonts.bold : fonts.regular;
  doc.font(font).fontSize(size);

  // 세로 섹션 헤더(stack): 글자는 세운 채(정립)로 쌓고, 가로 중심선·세로 등분
  // 양식(form1)과 같이 「업/체/현/황」 한 글자씩 — 문자열 회전(-90°)은 글자가 옆으로 누워 부적합
  if (cell.stack && cell.text != null && String(cell.text).length) {
    const chars = String(cell.text).replace(/\s+/g, '').split('');
    const n = chars.length;
    const topPad = Math.max(pad + 3, 6);
    const botPad = Math.max(pad + 3, 6);
    const y0 = y + topPad;
    const y1 = y + h - botPad - size;
    doc.fillColor(cell.color || TOKENS.TEXT);
    doc.font(font).fontSize(size);
    chars.forEach((ch, i) => {
      const cy = n === 1 ? y + (h - size) / 2 : y0 + ((y1 - y0) * i) / (n - 1);
      const cw = doc.widthOfString(ch);
      // 셀 기하 중심 − 글리프 폭/2 (좌측 pad 기준 left-align 흔들림 방지)
      const cx = x + (w - cw) / 2;
      doc.text(ch, cx, Math.max(y + 0.5, cy), { lineBreak: false });
    });
    if (trace) trace.push({ type: 'stack', text: String(cell.text), chars: n });
    doc.fillColor(TOKENS.TEXT);
    return;
  }

  const text = cellText(cell);
  const textH = text
    ? doc.heightOfString(text, { width: inner, lineGap: TOKENS.LINE_GAP })
    : 0;
  const checks = cell.checks ? layoutChecks(doc, fonts, cell.checks, inner, size) : null;
  const contentH = textH + (checks ? checks.height : 0);

  if (cell.valign === 'middle' || (cell.head && cell.valign !== 'top')) {
    cursorY = y + Math.max(pad, (h - contentH) / 2);
  }

  if (text) {
    doc.font(font).fontSize(size)
      .fillColor(cell.color || TOKENS.TEXT)
      .text(text, x + pad, cursorY, {
        width: inner,
        height: Math.max(h - pad, textH),
        align,
        lineGap: TOKENS.LINE_GAP,
        ellipsis: true,
      });
    cursorY += textH;
    if (trace) trace.push({ type: cell.head ? 'head' : 'text', text: String(cell.text) });
  }

  if (checks) {
    doc.font(fonts.regular).fontSize(size).fillColor(TOKENS.TEXT);
    checks.lines.forEach((line, li) => {
      const ly = cursorY + li * checks.lineH;
      // 가운데 정렬(상담대장 등)
      let shift = 0;
      if (align === 'center' && line.length) {
        const last = line[line.length - 1];
        shift = Math.max(0, (inner - (last.x + last.w)) / 2);
      }
      const ck = checks.checkSize || TOKENS.CHECK_SIZE;
      const cgap = checks.gap != null ? checks.gap : 3;
      line.forEach((seg) => {
        const bx = x + pad + shift + seg.x;
        let tx = bx;
        if (!seg.it.plain) {
          checkBox(doc, bx, ly + (checks.lineH - ck) / 2, ck, !!seg.it.checked);
          tx = bx + ck + cgap;
        }
        doc.text(seg.label, tx, ly + (checks.lineH - size) / 2 - 1, { lineBreak: false });
        if (trace) trace.push({ type: 'check', label: seg.label, checked: !!seg.it.checked, plain: !!seg.it.plain });
      });
    });
  }
  doc.fillColor(TOKENS.TEXT);
}

function placeCells(rows) {
  const occ = [];
  const placed = [];
  rows.forEach((row, r) => {
    occ[r] = occ[r] || [];
    let c = 0;
    const cells = Array.isArray(row) ? row : row.cells;
    cells.forEach((cell) => {
      while (occ[r][c]) c += 1;
      const cs = cell.colSpan || 1;
      const rs = cell.rowSpan || 1;
      for (let rr = r; rr < r + rs; rr += 1) {
        occ[rr] = occ[rr] || [];
        for (let cc = c; cc < c + cs; cc += 1) occ[rr][cc] = true;
      }
      placed.push({ cell, r, c, cs, rs });
      c += cs;
    });
  });
  return placed;
}

/**
 * 표 그리기. rows: 셀 배열 또는 {cells, minH}. 반환: 마지막 y.
 * spec: { x, y, colWidths, rows, size, minRowH, bottom, topY, repeatRows, trace }
 */
function drawTable(doc, fonts, spec) {
  const { colWidths, rows } = spec;
  const size = spec.size || TOKENS.BODY_SIZE;
  const minRowH = spec.minRowH || TOKENS.MIN_ROW_H;
  const box = contentBox(doc);
  const x0 = spec.x != null ? spec.x : box.left;
  let y = spec.y != null ? spec.y : doc.y;
  const bottom = spec.bottom != null ? spec.bottom : box.bottom;
  const topY = spec.topY != null ? spec.topY : box.top;
  const repeatRows = spec.repeatRows || 0;
  const trace = spec.trace || null;
  const n = rows.length;
  if (!n) return y;

  const colX = [0];
  colWidths.forEach((w, i) => colX.push(colX[i] + w));
  const placed = placeCells(rows);
  placed.forEach((p) => { p.w = colX[Math.min(p.c + p.cs, colWidths.length)] - colX[p.c]; });

  const heights = rows.map((row) => (Array.isArray(row) ? 0 : row.minH || 0)).map((h) => Math.max(h, minRowH));
  placed.filter((p) => p.rs === 1).forEach((p) => {
    heights[p.r] = Math.max(heights[p.r], measureCell(doc, fonts, p.cell, p.w, size));
  });
  placed.filter((p) => p.rs > 1).forEach((p) => {
    const end = Math.min(p.r + p.rs, n);
    const need = measureCell(doc, fonts, p.cell, p.w, size);
    let have = 0;
    for (let r = p.r; r < end; r += 1) have += heights[r];
    if (need > have) heights[end - 1] += need - have;
  });

  const rowTop = [0];
  heights.forEach((h, i) => rowTop.push(rowTop[i] + h));

  // unit boundaries: rowSpan 이 가로지르지 않는 지점에서만 쪽 나눔
  const starts = [0];
  for (let b = 1; b < n; b += 1) {
    const crossing = placed.some((p) => p.r < b && p.r + p.rs > b);
    if (!crossing) starts.push(b);
  }
  starts.push(n);

  const drawRange = (from, to, yy) => {
    const offset = yy - rowTop[from];
    placed.filter((p) => p.r >= from && p.r < to).forEach((p) => {
      const end = Math.min(p.r + p.rs, n);
      drawCell(doc, fonts, p, x0 + colX[p.c], offset + rowTop[p.r], p.w, rowTop[end] - rowTop[p.r], size, trace);
    });
  };

  for (let u = 0; u < starts.length - 1; u += 1) {
    const from = starts[u];
    const to = starts[u + 1];
    const uh = rowTop[to] - rowTop[from];
    if (y + uh > bottom && y > topY + 1) {
      doc.addPage();
      y = topY;
      if (repeatRows && from >= repeatRows) {
        drawRange(0, repeatRows, y);
        y += rowTop[repeatRows];
      }
    }
    drawRange(from, to, y);
    y += uh;
  }
  doc.y = y;
  return y;
}

function drawTitle(doc, fonts, title, o = {}) {
  const box = contentBox(doc);
  let y = o.y != null ? o.y : doc.y;
  const size = o.size || TOKENS.TITLE_SIZE;
  const hasLogos = Boolean(o.leftLogo || o.rightLogo);

  // 좌·우 로고 + 중앙 제목 (취업상담카드 원본 양식: 푸른등대 / 학교 로고)
  if (hasLogos) {
    const logoH = o.logoHeight != null ? o.logoHeight : 30;
    const logoMaxW = o.logoMaxW != null ? o.logoMaxW : 128;
    const afterGap = o.afterGap != null ? o.afterGap : 8;
    if (o.leftLogo) {
      try {
        doc.image(o.leftLogo, box.left, y, { fit: [logoMaxW, logoH], align: 'left', valign: 'center' });
      } catch (_) { /* missing/unsupported logo */ }
    }
    if (o.rightLogo) {
      try {
        doc.image(o.rightLogo, box.left + box.width - logoMaxW, y, {
          fit: [logoMaxW, logoH], align: 'right', valign: 'center',
        });
      } catch (_) { /* missing/unsupported logo */ }
    }
    const titleTop = y + Math.max(0, (logoH - size) / 2);
    doc.font(fonts.bold).fontSize(size).fillColor(TOKENS.TITLE)
      .text(title, box.left + logoMaxW + 4, titleTop, {
        width: Math.max(40, box.width - logoMaxW * 2 - 8),
        height: size + 6,
        align: 'center',
        lineBreak: false,
      });
    y += logoH + afterGap;
  } else {
    if (o.topText) {
      doc.font(fonts.regular).fontSize(8).fillColor(TOKENS.MUTED)
        .text(o.topText, box.left, y, { width: box.width, height: 12, align: 'left' });
      y += 14;
    }
    doc.font(fonts.bold).fontSize(size).fillColor(TOKENS.TITLE)
      .text(title, box.left, y, { width: box.width, height: size + 8, align: 'center' });
    y += size + 8;
  }
  if (o.rightText) {
    doc.font(fonts.regular).fontSize(9).fillColor(TOKENS.TEXT)
      .text(o.rightText, box.left, y, { width: box.width, height: 12, align: 'right' });
    y += 14;
  }
  doc.fillColor(TOKENS.TEXT);
  const bottomGap = o.bottomGap != null ? o.bottomGap : 4;
  doc.y = y + bottomGap;
  return y + bottomGap;
}

function finalizePages(doc, fonts, opts) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const m = doc.page.margins;
    const savedBottom = m.bottom;
    m.bottom = 0;
    const w = doc.page.width - m.left - m.right;
    const fy = doc.page.height - Math.max(savedBottom, 28) + 8;
    doc.font(fonts.regular).fontSize(7).fillColor(TOKENS.MUTED);
    if (opts.footer) {
      doc.text(opts.footer, m.left, fy, { width: w, height: 10, align: 'left' });
    }
    doc.text(`${i + 1} / ${range.count}`, m.left, fy, { width: w, height: 10, align: 'right' });
    if (opts.watermark) {
      const cx = doc.page.width / 2;
      const cy = doc.page.height / 2;
      doc.save();
      doc.opacity(0.14);
      doc.rotate(-35, { origin: [cx, cy] });
      doc.font(fonts.bold).fontSize(96).fillColor('#6b7280')
        .text(opts.watermark, cx - 250, cy - 55, { width: 500, height: 110, align: 'center' });
      doc.restore();
    }
    m.bottom = savedBottom;
  }
  doc.fillColor(TOKENS.TEXT);
}

/**
 * 공통 PDF 팩토리. draw(doc, fonts, helpers) 에서 drawTitle/drawTable 사용.
 * opts: { layout, margin, footer, watermark, title }
 */
function createSheetPdf(draw, opts = {}) {
  return createPdfBuffer(async (doc, fonts) => {
    await draw(doc, fonts);
    finalizePages(doc, fonts, opts);
  }, {
    layout: opts.layout || 'portrait',
    margin: opts.margin != null ? opts.margin : 40,
    bufferPages: true,
    title: opts.title,
  });
}

/** 사진 슬롯 정규화: Buffer|null 4칸 */
function normalizePhotos(list) {
  const out = [];
  for (let i = 0; i < TOKENS.MAX_PHOTOS; i += 1) out.push((list && list[i]) || null);
  return out;
}

module.exports = {
  TOKENS,
  H,
  T,
  C,
  P,
  checkItems,
  checkBox,
  contentBox,
  drawTable,
  drawTitle,
  createSheetPdf,
  normalizePhotos,
};
