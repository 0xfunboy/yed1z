export interface TerminalStyle {
  fg: string;
  bg: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

export interface TerminalCell {
  ch: string;
  fg: string;
  bg: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

const DEFAULT_STYLE: TerminalStyle = {
  fg: '',
  bg: '',
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
};

const ANSI_16 = [
  '#1b2029', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#d7dae0',
  '#5c6370', '#ff7b86', '#b5e890', '#ffd68a', '#7cc4ff', '#df9bff', '#7ee3ee', '#ffffff',
];

function color256(index: number): string {
  if (index < 0 || index > 255) return '';
  if (index < 16) return ANSI_16[index]!;
  if (index < 232) {
    const n = index - 16;
    const b = n % 6;
    const g = Math.floor(n / 6) % 6;
    const r = Math.floor(n / 36);
    const scale = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    return `rgb(${scale(r)},${scale(g)},${scale(b)})`;
  }
  const gray = 8 + (index - 232) * 10;
  return `rgb(${gray},${gray},${gray})`;
}

function emptyCell(style: TerminalStyle = DEFAULT_STYLE): TerminalCell {
  return { ch: ' ', fg: style.fg, bg: style.bg, bold: false, dim: false, italic: false, underline: false, inverse: false };
}

function makeRow(cols: number, style: TerminalStyle = DEFAULT_STYLE): TerminalCell[] {
  return Array.from({ length: cols }, () => emptyCell(style));
}

function styleKey(cell: TerminalCell): string {
  return `${cell.fg}|${cell.bg}|${cell.bold ? 1 : 0}${cell.dim ? 1 : 0}${cell.italic ? 1 : 0}${cell.underline ? 1 : 0}${cell.inverse ? 1 : 0}`;
}

/** Pure browser ANSI/VT100 terminal screen buffer & parser. */
export class TerminalEmulator {
  cols: number;
  rows: number;
  cursorX = 0;
  cursorY = 0;
  title = '';
  cursorVisible = true;
  bracketedPaste = false;
  appCursorKeys = false;

  private scrollTop = 0;
  private scrollBottom: number;
  private style: TerminalStyle = { ...DEFAULT_STYLE };
  private lines: TerminalCell[][];
  private scrollback: TerminalCell[][] = [];
  private readonly maxScrollback = 2000;
  private altActive = false;
  private mainState?: {
    lines: TerminalCell[][];
    cursorX: number;
    cursorY: number;
    scrollTop: number;
    scrollBottom: number;
    style: TerminalStyle;
  };
  private savedCursor = { x: 0, y: 0, style: { ...DEFAULT_STYLE } };
  private pendingWrap = false;
  private parserState: 'ground' | 'esc' | 'csi' | 'osc' | 'osc-esc' = 'ground';
  private csiBuffer = '';
  private oscBuffer = '';

  constructor(cols = 100, rows = 30) {
    this.cols = Math.max(10, cols);
    this.rows = Math.max(4, rows);
    this.scrollBottom = this.rows - 1;
    this.lines = Array.from({ length: this.rows }, () => makeRow(this.cols));
  }

  clear(): void {
    this.scrollback = [];
    this.lines = Array.from({ length: this.rows }, () => makeRow(this.cols));
    this.cursorX = 0;
    this.cursorY = 0;
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
    this.pendingWrap = false;
  }

  resize(nextCols: number, nextRows: number): void {
    const cols = Math.max(10, Math.min(400, Math.floor(nextCols)));
    const rows = Math.max(4, Math.min(200, Math.floor(nextRows)));
    if (cols === this.cols && rows === this.rows) return;
    const resizeRows = (grid: TerminalCell[][]) =>
      grid.map(row => {
        if (row.length === cols) return row;
        if (row.length > cols) return row.slice(0, cols);
        return [...row, ...makeRow(cols - row.length)];
      });
    this.lines = resizeRows(this.lines);
    if (rows > this.rows) {
      while (this.lines.length < rows) this.lines.push(makeRow(cols));
    } else if (rows < this.rows) {
      while (this.lines.length > rows) {
        if (this.cursorY > rows - 1) {
          const top = this.lines.shift()!;
          if (!this.altActive) {
            this.scrollback.push(top);
            if (this.scrollback.length > this.maxScrollback) this.scrollback.shift();
          }
          this.cursorY--;
        } else {
          this.lines.pop();
        }
      }
    }
    this.cols = cols;
    this.rows = rows;
    this.scrollTop = 0;
    this.scrollBottom = rows - 1;
    this.cursorX = Math.max(0, Math.min(cols - 1, this.cursorX));
    this.cursorY = Math.max(0, Math.min(rows - 1, this.cursorY));
    this.pendingWrap = false;
  }

  write(data: string): void {
    for (const ch of data) {
      const code = ch.codePointAt(0)!;
      if (this.parserState === 'osc') {
        if (code === 0x07) {
          this.handleOsc(this.oscBuffer);
          this.oscBuffer = '';
          this.parserState = 'ground';
        } else if (code === 0x1b) {
          this.parserState = 'osc-esc';
        } else {
          if (this.oscBuffer.length < 2048) this.oscBuffer += ch;
        }
        continue;
      }
      if (this.parserState === 'osc-esc') {
        if (ch === '\\') {
          this.handleOsc(this.oscBuffer);
          this.oscBuffer = '';
          this.parserState = 'ground';
        } else {
          this.parserState = 'osc';
          if (this.oscBuffer.length < 2048) this.oscBuffer += '\x1b' + ch;
        }
        continue;
      }
      if (this.parserState === 'esc') {
        this.parserState = 'ground';
        if (ch === '[') {
          this.csiBuffer = '';
          this.parserState = 'csi';
        } else if (ch === ']') {
          this.oscBuffer = '';
          this.parserState = 'osc';
        } else if (ch === '7') {
          this.saveCursor();
        } else if (ch === '8') {
          this.restoreCursor();
        } else if (ch === 'M') {
          this.reverseIndex();
        } else if (ch === 'D') {
          this.lineFeed();
        } else if (ch === 'E') {
          this.cursorX = 0;
          this.pendingWrap = false;
          this.lineFeed();
        } else if (ch === 'c') {
          this.style = { ...DEFAULT_STYLE };
          this.clear();
        }
        continue;
      }
      if (this.parserState === 'csi') {
        if (code >= 0x40 && code <= 0x7e) {
          const seq = this.csiBuffer;
          this.csiBuffer = '';
          this.parserState = 'ground';
          this.handleCsi(seq, ch);
        } else {
          if (this.csiBuffer.length < 256) this.csiBuffer += ch;
        }
        continue;
      }

      if (code === 0x1b) {
        this.parserState = 'esc';
      } else if (code === 0x0d) {
        this.cursorX = 0;
        this.pendingWrap = false;
      } else if (code === 0x0a || code === 0x0b || code === 0x0c) {
        this.lineFeed();
      } else if (code === 0x08) {
        if (this.pendingWrap) this.pendingWrap = false;
        else if (this.cursorX > 0) this.cursorX--;
      } else if (code === 0x09) {
        this.pendingWrap = false;
        this.cursorX = Math.min(this.cols - 1, (Math.floor(this.cursorX / 8) + 1) * 8);
      } else if (code >= 0x20 && code !== 0x7f) {
        this.putChar(ch);
      }
    }
  }

  private putChar(ch: string): void {
    if (this.pendingWrap) {
      this.cursorX = 0;
      this.pendingWrap = false;
      this.lineFeed();
    }
    const row = this.lines[this.cursorY]!;
    row[this.cursorX] = {
      ch,
      fg: this.style.fg,
      bg: this.style.bg,
      bold: this.style.bold,
      dim: this.style.dim,
      italic: this.style.italic,
      underline: this.style.underline,
      inverse: this.style.inverse,
    };
    if (this.cursorX >= this.cols - 1) {
      this.pendingWrap = true;
    } else {
      this.cursorX++;
    }
  }

  private lineFeed(): void {
    this.pendingWrap = false;
    if (this.cursorY === this.scrollBottom) {
      this.scrollUp(1);
    } else if (this.cursorY < this.rows - 1) {
      this.cursorY++;
    }
  }

  private reverseIndex(): void {
    this.pendingWrap = false;
    if (this.cursorY === this.scrollTop) {
      this.scrollDown(1);
    } else if (this.cursorY > 0) {
      this.cursorY--;
    }
  }

  private scrollUp(count: number): void {
    const n = Math.min(count, this.scrollBottom - this.scrollTop + 1);
    for (let i = 0; i < n; i++) {
      const removed = this.lines.splice(this.scrollTop, 1)[0]!;
      if (!this.altActive && this.scrollTop === 0) {
        this.scrollback.push(removed);
        if (this.scrollback.length > this.maxScrollback) this.scrollback.shift();
      }
      this.lines.splice(this.scrollBottom, 0, makeRow(this.cols, this.style));
    }
  }

  private scrollDown(count: number): void {
    const n = Math.min(count, this.scrollBottom - this.scrollTop + 1);
    for (let i = 0; i < n; i++) {
      this.lines.splice(this.scrollBottom, 1);
      this.lines.splice(this.scrollTop, 0, makeRow(this.cols, this.style));
    }
  }

  private saveCursor(): void {
    this.savedCursor = { x: this.cursorX, y: this.cursorY, style: { ...this.style } };
  }

  private restoreCursor(): void {
    this.cursorX = Math.max(0, Math.min(this.cols - 1, this.savedCursor.x));
    this.cursorY = Math.max(0, Math.min(this.rows - 1, this.savedCursor.y));
    this.style = { ...this.savedCursor.style };
    this.pendingWrap = false;
  }

  private handleOsc(raw: string): void {
    const sep = raw.indexOf(';');
    if (sep < 0) return;
    const code = raw.slice(0, sep);
    if (code === '0' || code === '2') {
      this.title = raw.slice(sep + 1).replace(/[\x00-\x1f\x7f]/gu, '').slice(0, 120);
    }
  }

  private handleCsi(seq: string, final: string): void {
    const priv = seq.startsWith('?');
    const clean = priv ? seq.slice(1) : seq;
    const params = clean ? clean.split(';').map(part => (part === '' ? 0 : Number.parseInt(part, 10) || 0)) : [];
    const p0 = (fallback = 1) => (!params.length || params[0] === 0 ? fallback : params[0]!);
    const pAt = (idx: number, fallback = 1) => (params[idx] === undefined || params[idx] === 0 ? fallback : params[idx]!);

    if (priv) {
      if (final === 'h' || final === 'l') {
        const enable = final === 'h';
        for (const mode of params) {
          if (mode === 1) this.appCursorKeys = enable;
          else if (mode === 25) this.cursorVisible = enable;
          else if (mode === 2004) this.bracketedPaste = enable;
          else if (mode === 1049 || mode === 1047 || mode === 47) this.setAltScreen(enable);
        }
      }
      return;
    }

    switch (final) {
      case 'A': this.pendingWrap = false; this.cursorY = Math.max(this.scrollTop, this.cursorY - p0()); break;
      case 'B': this.pendingWrap = false; this.cursorY = Math.min(this.scrollBottom, this.cursorY + p0()); break;
      case 'C': this.pendingWrap = false; this.cursorX = Math.min(this.cols - 1, this.cursorX + p0()); break;
      case 'D': this.pendingWrap = false; this.cursorX = Math.max(0, this.cursorX - p0()); break;
      case 'E': this.pendingWrap = false; this.cursorX = 0; this.cursorY = Math.min(this.scrollBottom, this.cursorY + p0()); break;
      case 'F': this.pendingWrap = false; this.cursorX = 0; this.cursorY = Math.max(this.scrollTop, this.cursorY - p0()); break;
      case 'G': this.pendingWrap = false; this.cursorX = Math.max(0, Math.min(this.cols - 1, p0() - 1)); break;
      case 'd': this.pendingWrap = false; this.cursorY = Math.max(0, Math.min(this.rows - 1, p0() - 1)); break;
      case 'H':
      case 'f': {
        this.pendingWrap = false;
        this.cursorY = Math.max(0, Math.min(this.rows - 1, pAt(0, 1) - 1));
        this.cursorX = Math.max(0, Math.min(this.cols - 1, pAt(1, 1) - 1));
        break;
      }
      case 's': this.saveCursor(); break;
      case 'u': this.restoreCursor(); break;
      case 'J': {
        this.pendingWrap = false;
        const mode = params[0] ?? 0;
        if (mode === 2 || mode === 3) {
          if (mode === 3) this.scrollback = [];
          this.lines = Array.from({ length: this.rows }, () => makeRow(this.cols, this.style));
        } else if (mode === 0) {
          const row = this.lines[this.cursorY]!;
          for (let x = this.cursorX; x < this.cols; x++) row[x] = emptyCell(this.style);
          for (let y = this.cursorY + 1; y < this.rows; y++) this.lines[y] = makeRow(this.cols, this.style);
        } else if (mode === 1) {
          for (let y = 0; y < this.cursorY; y++) this.lines[y] = makeRow(this.cols, this.style);
          const row = this.lines[this.cursorY]!;
          for (let x = 0; x <= this.cursorX; x++) row[x] = emptyCell(this.style);
        }
        break;
      }
      case 'K': {
        this.pendingWrap = false;
        const mode = params[0] ?? 0;
        const row = this.lines[this.cursorY]!;
        if (mode === 0) for (let x = this.cursorX; x < this.cols; x++) row[x] = emptyCell(this.style);
        else if (mode === 1) for (let x = 0; x <= this.cursorX; x++) row[x] = emptyCell(this.style);
        else if (mode === 2) this.lines[this.cursorY] = makeRow(this.cols, this.style);
        break;
      }
      case 'X': {
        const count = Math.min(this.cols - this.cursorX, p0());
        const row = this.lines[this.cursorY]!;
        for (let i = 0; i < count; i++) row[this.cursorX + i] = emptyCell(this.style);
        break;
      }
      case 'P': {
        const count = Math.min(this.cols - this.cursorX, p0());
        const row = this.lines[this.cursorY]!;
        row.splice(this.cursorX, count);
        while (row.length < this.cols) row.push(emptyCell(this.style));
        break;
      }
      case '@': {
        const count = Math.min(this.cols - this.cursorX, p0());
        const row = this.lines[this.cursorY]!;
        row.splice(this.cursorX, 0, ...Array.from({ length: count }, () => emptyCell(this.style)));
        row.length = this.cols;
        break;
      }
      case 'L': {
        const count = Math.min(this.scrollBottom - this.cursorY + 1, p0());
        for (let i = 0; i < count; i++) {
          this.lines.splice(this.scrollBottom, 1);
          this.lines.splice(this.cursorY, 0, makeRow(this.cols, this.style));
        }
        break;
      }
      case 'M': {
        const count = Math.min(this.scrollBottom - this.cursorY + 1, p0());
        for (let i = 0; i < count; i++) {
          this.lines.splice(this.cursorY, 1);
          this.lines.splice(this.scrollBottom, 0, makeRow(this.cols, this.style));
        }
        break;
      }
      case 'S': this.scrollUp(p0()); break;
      case 'T': this.scrollDown(p0()); break;
      case 'r': {
        const top = Math.max(0, pAt(0, 1) - 1);
        const bottom = Math.min(this.rows - 1, pAt(1, this.rows) - 1);
        if (top < bottom) {
          this.scrollTop = top;
          this.scrollBottom = bottom;
        } else {
          this.scrollTop = 0;
          this.scrollBottom = this.rows - 1;
        }
        this.cursorX = 0;
        this.cursorY = 0;
        this.pendingWrap = false;
        break;
      }
      case 'm': this.applySgr(params.length ? params : [0]); break;
      default: break;
    }
  }

  private setAltScreen(enable: boolean): void {
    if (enable && !this.altActive) {
      this.mainState = {
        lines: this.lines,
        cursorX: this.cursorX,
        cursorY: this.cursorY,
        scrollTop: this.scrollTop,
        scrollBottom: this.scrollBottom,
        style: { ...this.style },
      };
      this.altActive = true;
      this.lines = Array.from({ length: this.rows }, () => makeRow(this.cols));
      this.cursorX = 0;
      this.cursorY = 0;
      this.scrollTop = 0;
      this.scrollBottom = this.rows - 1;
      this.pendingWrap = false;
    } else if (!enable && this.altActive && this.mainState) {
      this.altActive = false;
      this.lines = this.mainState.lines;
      this.cursorX = this.mainState.cursorX;
      this.cursorY = this.mainState.cursorY;
      this.scrollTop = this.mainState.scrollTop;
      this.scrollBottom = this.mainState.scrollBottom;
      this.style = this.mainState.style;
      this.mainState = undefined;
      this.resize(this.cols, this.rows);
    }
  }

  private applySgr(params: number[]): void {
    for (let i = 0; i < params.length; i++) {
      const code = params[i]!;
      if (code === 0) this.style = { ...DEFAULT_STYLE };
      else if (code === 1) this.style.bold = true;
      else if (code === 2) this.style.dim = true;
      else if (code === 3) this.style.italic = true;
      else if (code === 4) this.style.underline = true;
      else if (code === 7) this.style.inverse = true;
      else if (code === 22) { this.style.bold = false; this.style.dim = false; }
      else if (code === 23) this.style.italic = false;
      else if (code === 24) this.style.underline = false;
      else if (code === 27) this.style.inverse = false;
      else if (code >= 30 && code <= 37) this.style.fg = ANSI_16[code - 30]!;
      else if (code === 39) this.style.fg = '';
      else if (code >= 40 && code <= 47) this.style.bg = ANSI_16[code - 40]!;
      else if (code === 49) this.style.bg = '';
      else if (code >= 90 && code <= 97) this.style.fg = ANSI_16[8 + code - 90]!;
      else if (code >= 100 && code <= 107) this.style.bg = ANSI_16[8 + code - 100]!;
      else if (code === 38 || code === 48) {
        const isFg = code === 38;
        const mode = params[i + 1];
        if (mode === 5 && params[i + 2] !== undefined) {
          const col = color256(params[i + 2]!);
          if (isFg) this.style.fg = col;
          else this.style.bg = col;
          i += 2;
        } else if (mode === 2 && params[i + 4] !== undefined) {
          const r = Math.max(0, Math.min(255, params[i + 2]!));
          const g = Math.max(0, Math.min(255, params[i + 3]!));
          const b = Math.max(0, Math.min(255, params[i + 4]!));
          const col = `rgb(${r},${g},${b})`;
          if (isFg) this.style.fg = col;
          else this.style.bg = col;
          i += 4;
        }
      }
    }
  }

  renderTextLines(includeScrollback = false): string[] {
    const source = includeScrollback && !this.altActive ? [...this.scrollback, ...this.lines] : this.lines;
    return source.map(row => row.map(cell => cell.ch).join('').replace(/\s+$/u, ''));
  }

  renderInto(container: HTMLElement, doc: Document, focused = false): void {
    const fragment = doc.createDocumentFragment();
    const visibleHistory = this.altActive ? [] : this.scrollback.slice(-400);
    const total = visibleHistory.length + this.lines.length;
    for (let idx = 0; idx < total; idx++) {
      const isLive = idx >= visibleHistory.length;
      const row = isLive ? this.lines[idx - visibleHistory.length]! : visibleHistory[idx]!;
      const y = isLive ? idx - visibleHistory.length : -1;
      const lineEl = doc.createElement('div');
      lineEl.className = 'wb-term-line';
      let lastCol = row.length - 1;
      const hasCursorOnRow = isLive && this.cursorVisible && y === this.cursorY;
      while (lastCol >= 0) {
        const cell = row[lastCol]!;
        if (cell.ch !== ' ' || cell.bg || cell.inverse || cell.underline || (hasCursorOnRow && lastCol === this.cursorX)) break;
        lastCol--;
      }
      let col = 0;
      while (col <= lastCol) {
        const cell = row[col]!;
        const isCursor = hasCursorOnRow && col === this.cursorX;
        const key = styleKey(cell);
        let text = cell.ch;
        let end = col + 1;
        if (!isCursor) {
          while (end <= lastCol) {
            if (hasCursorOnRow && end === this.cursorX) break;
            if (styleKey(row[end]!) !== key) break;
            text += row[end]!.ch;
            end++;
          }
        }
        const needsSpan = isCursor || key !== '||00000';
        if (!needsSpan) {
          lineEl.append(doc.createTextNode(text));
        } else {
          const span = doc.createElement('span');
          span.textContent = text;
          if (isCursor) span.className = focused ? 'wb-term-cursor focused' : 'wb-term-cursor';
          const fg = cell.inverse ? (cell.bg || 'var(--bg)') : cell.fg;
          const bg = cell.inverse ? (cell.fg || 'var(--ink)') : cell.bg;
          if (fg) span.style.color = fg;
          if (bg) span.style.backgroundColor = bg;
          if (cell.bold) span.style.fontWeight = '700';
          if (cell.dim) span.style.opacity = '0.72';
          if (cell.italic) span.style.fontStyle = 'italic';
          if (cell.underline) span.style.textDecoration = 'underline';
          lineEl.append(span);
        }
        col = end;
      }
      if (!lineEl.childNodes.length) lineEl.textContent = '\u00a0';
      fragment.append(lineEl);
    }
    container.replaceChildren(fragment);
  }
}
