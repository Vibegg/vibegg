const SVG_NS = 'http://www.w3.org/2000/svg';

type GlyphRows = readonly string[];

const GLYPHS: Readonly<Record<string, GlyphRows>> = {
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  V: ['#...#', '#...#', '#...#', '#...#', '.#.#.', '.#.#.', '..#..'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
};

interface PixelSpan {
  x: number;
  y: number;
  w: number;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function measureWord(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    width += ch === ' ' ? 3 : 5;
    if (i < text.length - 1) width += 1;
  }
  return width;
}

function collectWordSpans(text: string, startX: number, startY: number): PixelSpan[] {
  const spans: PixelSpan[] = [];
  let cursorX = startX;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === ' ') {
      cursorX += 4;
      continue;
    }
    const rows = GLYPHS[ch];
    if (!rows) {
      cursorX += 6;
      continue;
    }
    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];
      if (!row) continue;
      let runStart = -1;
      for (let col = 0; col <= row.length; col++) {
        const filled = col < row.length && row.charAt(col) === '#';
        if (filled && runStart === -1) {
          runStart = col;
        } else if (!filled && runStart !== -1) {
          spans.push({
            x: cursorX + runStart,
            y: startY + rowIdx,
            w: col - runStart,
          });
          runStart = -1;
        }
      }
    }
    cursorX += 6;
  }
  return spans;
}

function appendSpans(
  parent: SVGGElement,
  spans: readonly PixelSpan[],
  offsetX: number,
  offsetY: number,
  fill: string,
  rowFilter?: (rowOffset: number) => boolean,
  baseY = 0,
): void {
  for (const s of spans) {
    if (rowFilter && !rowFilter(s.y - baseY)) continue;
    parent.appendChild(
      svgEl('rect', {
        x: s.x + offsetX,
        y: s.y + offsetY,
        width: s.w,
        height: 1,
        fill,
      }),
    );
  }
}

/**
 * Builds the custom two-line pixel-art title logo ("TRAIN SEVEN" / "COURIER")
 * with warm cream, gold, dark navy chunky extruded shadows, and rail/speed-line motif.
 */
export function createTitleLogoSvg(): SVGSVGElement {
  // Line 1: "TRAIN SEVEN" = 10 letters * 5 + 1 space * 3 + 10 gaps * 1 = 63 px
  // Line 2: "COURIER" = 7 letters * 5 + 6 gaps * 1 = 41 px
  const line1Width = measureWord('TRAIN SEVEN'); // 63
  const line2Width = measureWord('COURIER'); // 41
  const padX = 12;
  const totalW = line1Width + padX * 2; // 87
  const totalH = 26;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${totalW} ${totalH}`,
    class: 'ts-logo-svg',
    'shape-rendering': 'crispEdges',
    role: 'img',
    'aria-label': 'Train Seven Courier',
  });

  const line1X = Math.floor((totalW - line1Width) / 2);
  const line1Y = 2;
  const line2X = Math.floor((totalW - line2Width) / 2);
  const line2Y = 14;

  const line1Spans = collectWordSpans('TRAIN SEVEN', line1X, line1Y);
  const line2Spans = collectWordSpans('COURIER', line2X, line2Y);

  // Rail track motif between the two lines
  const railGroup = svgEl('g', {});
  railGroup.appendChild(svgEl('rect', { x: 4, y: 11, width: totalW - 8, height: 1, fill: '#0E152B' }));
  railGroup.appendChild(svgEl('rect', { x: 6, y: 10, width: totalW - 12, height: 1, fill: '#F7B538' }));
  for (let tx = 8; tx < totalW - 8; tx += 4) {
    railGroup.appendChild(svgEl('rect', { x: tx, y: 11, width: 2, height: 1, fill: '#2B3A67' }));
  }
  svg.appendChild(railGroup);

  // Graphic speed lines flanking "COURIER"
  const speedGroup = svgEl('g', {});
  const leftLines: ReadonlyArray<[number, number, number, string]> = [
    [2, line2Y + 1, 14, '#0E152B'],
    [1, line2Y + 1, 13, '#FFF4D9'],
    [5, line2Y + 3, 11, '#0E152B'],
    [4, line2Y + 3, 10, '#FFD24C'],
    [8, line2Y + 5, 8, '#0E152B'],
    [7, line2Y + 5, 7, '#FF8A5B'],
  ];
  for (const [x, y, w, fill] of leftLines) {
    speedGroup.appendChild(svgEl('rect', { x, y, width: w, height: 1, fill }));
  }
  const rightBase = line2X + line2Width + 3;
  const rightLines: ReadonlyArray<[number, number, number, string]> = [
    [rightBase + 1, line2Y + 1, 14, '#0E152B'],
    [rightBase, line2Y + 1, 13, '#FFF4D9'],
    [rightBase + 1, line2Y + 3, 11, '#0E152B'],
    [rightBase, line2Y + 3, 10, '#FFD24C'],
    [rightBase + 1, line2Y + 5, 8, '#0E152B'],
    [rightBase, line2Y + 5, 7, '#FF8A5B'],
  ];
  for (const [x, y, w, fill] of rightLines) {
    speedGroup.appendChild(svgEl('rect', { x, y, width: w, height: 1, fill }));
  }
  svg.appendChild(speedGroup);

  // Chunky dark navy extruded shadow for Line 1 ("TRAIN SEVEN")
  const l1Shadow = svgEl('g', {});
  appendSpans(l1Shadow, line1Spans, 2, 2, '#0B1022');
  appendSpans(l1Shadow, line1Spans, 1, 2, '#0E152B');
  appendSpans(l1Shadow, line1Spans, 2, 1, '#0E152B');
  appendSpans(l1Shadow, line1Spans, 1, 1, '#162040');
  appendSpans(l1Shadow, line1Spans, -1, 0, '#0E152B');
  appendSpans(l1Shadow, line1Spans, 0, -1, '#0E152B');
  svg.appendChild(l1Shadow);

  // Line 1 fill: Warm cream top -> soft gold mid -> rich gold bottom
  const l1Fill = svgEl('g', {});
  appendSpans(l1Fill, line1Spans, 0, 0, '#FFF6E0', (r) => r <= 2, line1Y);
  appendSpans(l1Fill, line1Spans, 0, 0, '#FFE082', (r) => r === 3 || r === 4, line1Y);
  appendSpans(l1Fill, line1Spans, 0, 0, '#F5AE2D', (r) => r >= 5, line1Y);
  svg.appendChild(l1Fill);

  // Chunky dark navy extruded shadow for Line 2 ("COURIER")
  const l2Shadow = svgEl('g', {});
  appendSpans(l2Shadow, line2Spans, 2, 2, '#0B1022');
  appendSpans(l2Shadow, line2Spans, 1, 2, '#0E152B');
  appendSpans(l2Shadow, line2Spans, 2, 1, '#0E152B');
  appendSpans(l2Shadow, line2Spans, 1, 1, '#162040');
  appendSpans(l2Shadow, line2Spans, -1, 0, '#0E152B');
  appendSpans(l2Shadow, line2Spans, 0, -1, '#0E152B');
  svg.appendChild(l2Shadow);

  // Line 2 fill: Bright gold top -> warm amber bottom
  const l2Fill = svgEl('g', {});
  appendSpans(l2Fill, line2Spans, 0, 0, '#FFD84D', (r) => r <= 2, line2Y);
  appendSpans(l2Fill, line2Spans, 0, 0, '#F5A623', (r) => r === 3 || r === 4, line2Y);
  appendSpans(l2Fill, line2Spans, 0, 0, '#E07A2B', (r) => r >= 5, line2Y);
  svg.appendChild(l2Fill);

  return svg;
}

export function createPlayIconSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 8 9',
    class: 'ts-icon ts-icon-play',
    'shape-rendering': 'crispEdges',
    'aria-hidden': 'true',
  });
  const rects: ReadonlyArray<[number, number, number, number]> = [
    [1, 0, 1, 9],
    [2, 1, 1, 7],
    [3, 2, 1, 5],
    [4, 3, 1, 3],
    [5, 4, 1, 1],
  ];
  for (const [x, y, w, h] of rects) {
    svg.appendChild(svgEl('rect', { x, y, width: w, height: h, fill: 'currentColor' }));
  }
  return svg;
}

export function createPauseIconSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 10 10',
    class: 'ts-icon',
    'shape-rendering': 'crispEdges',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('rect', { x: 2, y: 1, width: 2, height: 8, fill: 'currentColor' }));
  svg.appendChild(svgEl('rect', { x: 6, y: 1, width: 2, height: 8, fill: 'currentColor' }));
  return svg;
}

export function createParcelIconSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 10 10',
    class: 'ts-icon ts-icon-parcel',
    'shape-rendering': 'crispEdges',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('rect', { x: 1, y: 2, width: 8, height: 7, fill: '#D98A3C' }));
  svg.appendChild(svgEl('rect', { x: 1, y: 2, width: 8, height: 2, fill: '#F2B863' }));
  svg.appendChild(svgEl('rect', { x: 4, y: 2, width: 2, height: 7, fill: '#FFF4D9' }));
  svg.appendChild(svgEl('rect', { x: 1, y: 4, width: 8, height: 1, fill: '#9A5B22' }));
  return svg;
}

export function createSpeakerIconSvg(muted: boolean): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 12 10',
    class: 'ts-icon',
    'shape-rendering': 'crispEdges',
    'aria-hidden': 'true',
  });
  // Speaker body
  svg.appendChild(svgEl('rect', { x: 1, y: 3, width: 2, height: 4, fill: 'currentColor' }));
  svg.appendChild(svgEl('rect', { x: 3, y: 2, width: 1, height: 6, fill: 'currentColor' }));
  svg.appendChild(svgEl('rect', { x: 4, y: 1, width: 2, height: 8, fill: 'currentColor' }));

  if (muted) {
    // Crisp pixel X
    svg.appendChild(svgEl('rect', { x: 8, y: 3, width: 1, height: 1, fill: '#FF6B6B' }));
    svg.appendChild(svgEl('rect', { x: 10, y: 3, width: 1, height: 1, fill: '#FF6B6B' }));
    svg.appendChild(svgEl('rect', { x: 9, y: 4, width: 1, height: 2, fill: '#FF6B6B' }));
    svg.appendChild(svgEl('rect', { x: 8, y: 6, width: 1, height: 1, fill: '#FF6B6B' }));
    svg.appendChild(svgEl('rect', { x: 10, y: 6, width: 1, height: 1, fill: '#FF6B6B' }));
  } else {
    // Sound waves
    svg.appendChild(svgEl('rect', { x: 8, y: 3, width: 1, height: 4, fill: 'currentColor' }));
    svg.appendChild(svgEl('rect', { x: 10, y: 2, width: 1, height: 6, fill: 'currentColor' }));
  }
  return svg;
}
