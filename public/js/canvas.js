export const LOGICAL_WIDTH = 800;
export const LOGICAL_HEIGHT = 600;
export const BACKGROUND_COLOR = '#FFFFFF';

export const BRUSH_SIZES = [3, 6, 12, 20, 32];

export const PALETTE = [
  '#111827', '#FFFFFF', '#6B7280', '#D1D5DB',
  '#EF4444', '#991B1B', '#F97316', '#F59E0B',
  '#FDE047', '#84CC16', '#22C55E', '#15803D',
  '#06B6D4', '#3B82F6', '#1D4ED8', '#6366F1',
  '#A855F7', '#EC4899', '#92400E', '#FDBA74',
];

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function makeStrokeId() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export class DrawCanvas {
  constructor(canvasEl, { onStroke, onFill } = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d', { willReadFrequently: true });
    this.onStroke = onStroke;
    this.onFill = onFill;

    this.canDraw = false;
    this.tool = 'brush';
    this.color = PALETTE[0];
    this.size = BRUSH_SIZES[1];

    this.isPointerDown = false;
    this.activePointerId = null;
    this.currentStrokeId = null;
    this.lastPoint = null;
    this.pendingPoints = [];
    this.flushTimer = null;

    this.canvas.width = LOGICAL_WIDTH;
    this.canvas.height = LOGICAL_HEIGHT;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.clearLocal();

    this._bindEvents();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => this._handlePointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._handlePointerMove(e));
    window.addEventListener('pointerup', (e) => this._handlePointerUp(e));
    window.addEventListener('pointercancel', (e) => this._handlePointerUp(e));
  }

  setCanDraw(allowed) {
    this.canDraw = Boolean(allowed);
    if (!this.canDraw && this.isPointerDown) {
      this._finishStroke();
    }
    this._updateCursor();
  }

  setTool(tool) {
    if (tool !== 'brush' && tool !== 'eraser' && tool !== 'fill') return;
    this.tool = tool;
    this._updateCursor();
  }

  setColor(hex) {
    this.color = hex;
  }

  setSize(size) {
    this.size = Math.min(40, Math.max(1, Number(size) || 6));
  }

  _updateCursor() {
    this.canvas.classList.toggle('can-draw', this.canDraw && this.tool !== 'fill');
    this.canvas.classList.toggle('can-fill', this.canDraw && this.tool === 'fill');
  }

  getNormalizedPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
    };
  }

  _handlePointerDown(e) {
    if (!this.canDraw) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();

    const pt = this.getNormalizedPoint(e);

    if (this.tool === 'fill') {
      this.applyFill(pt.x, pt.y, this.color);
      if (this.onFill) this.onFill({ x: pt.x, y: pt.y, color: this.color });
      return;
    }

    this.isPointerDown = true;
    this.activePointerId = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    this.currentStrokeId = makeStrokeId();
    this.lastPoint = pt;
    this.pendingPoints = [pt];

    const strokeColor = this.tool === 'eraser' ? BACKGROUND_COLOR : this.color;
    this.drawSegment(pt, pt, strokeColor, this.size);
    this._scheduleFlush(true);
  }

  _handlePointerMove(e) {
    if (!this.isPointerDown || e.pointerId !== this.activePointerId) return;
    e.preventDefault();

    const pt = this.getNormalizedPoint(e);
    if (this.lastPoint) {
      const dx = pt.x - this.lastPoint.x;
      const dy = pt.y - this.lastPoint.y;
      if (dx * dx + dy * dy < 0.000004) return; // Skip micro-jitter
    }

    const strokeColor = this.tool === 'eraser' ? BACKGROUND_COLOR : this.color;
    this.drawSegment(this.lastPoint || pt, pt, strokeColor, this.size);
    this.lastPoint = pt;
    this.pendingPoints.push(pt);
    this._scheduleFlush(false);
  }

  _handlePointerUp(e) {
    if (!this.isPointerDown || (e && e.pointerId !== this.activePointerId)) return;
    this._finishStroke();
  }

  _scheduleFlush(isStart) {
    if (isStart) {
      this._flush(true, false);
      return;
    }
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this._flush(false, false);
    }, 24);
  }

  _flush(isStart, isEnd) {
    if (!this.currentStrokeId || this.pendingPoints.length === 0) return;
    const points = this.pendingPoints;
    this.pendingPoints = [];

    const payload = {
      type: this.tool === 'eraser' ? 'eraser' : 'brush',
      strokeId: this.currentStrokeId,
      color: this.tool === 'eraser' ? BACKGROUND_COLOR : this.color,
      size: this.size,
      points,
      isStart,
      isEnd,
    };

    // Keep the final point as anchor for seamless connecting line on next batch.
    if (!isEnd && points.length > 0) {
      this.lastPoint = points[points.length - 1];
    }

    if (this.onStroke) this.onStroke(payload);
  }

  _finishStroke() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.pendingPoints.length > 0) {
      this._flush(false, true);
    } else if (this.lastPoint && this.currentStrokeId && this.onStroke) {
      this.onStroke({
        type: this.tool === 'eraser' ? 'eraser' : 'brush',
        strokeId: this.currentStrokeId,
        color: this.tool === 'eraser' ? BACKGROUND_COLOR : this.color,
        size: this.size,
        points: [this.lastPoint],
        isStart: false,
        isEnd: true,
      });
    }
    this.isPointerDown = false;
    this.activePointerId = null;
    this.currentStrokeId = null;
    this.lastPoint = null;
    this.pendingPoints = [];
  }

  clearLocal() {
    this.ctx.save();
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.fillStyle = BACKGROUND_COLOR;
    this.ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this.ctx.restore();
  }

  drawSegment(from, to, color, size) {
    const ctx = this.ctx;
    const x1 = from.x * LOGICAL_WIDTH;
    const y1 = from.y * LOGICAL_HEIGHT;
    const x2 = to.x * LOGICAL_WIDTH;
    const y2 = to.y * LOGICAL_HEIGHT;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (x1 === x2 && y1 === y2) {
      ctx.beginPath();
      ctx.arc(x1, y1, size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPoints(points, color, size) {
    if (!Array.isArray(points) || points.length === 0) return;
    if (points.length === 1) {
      this.drawSegment(points[0], points[0], color, size);
      return;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0].x * LOGICAL_WIDTH, points[0].y * LOGICAL_HEIGHT);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x * LOGICAL_WIDTH, points[i].y * LOGICAL_HEIGHT);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Scanline flood fill with a visited bitmap and mild anti-aliasing tolerance.
   */
  applyFill(normX, normY, hexColor) {
    const w = LOGICAL_WIDTH;
    const h = LOGICAL_HEIGHT;
    const startX = Math.min(w - 1, Math.max(0, Math.floor(normX * w)));
    const startY = Math.min(h - 1, Math.max(0, Math.floor(normY * h)));

    const imageData = this.ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    const [fillR, fillG, fillB] = hexToRgb(hexColor);
    const startIdx = (startY * w + startX) * 4;
    const targetR = data[startIdx];
    const targetG = data[startIdx + 1];
    const targetB = data[startIdx + 2];

    if (
      Math.abs(targetR - fillR) <= 2
      && Math.abs(targetG - fillG) <= 2
      && Math.abs(targetB - fillB) <= 2
    ) {
      return;
    }

    const tolerance = 32;
    const visited = new Uint8Array(w * h);

    const matches = (pixelPos) => {
      if (visited[pixelPos]) return false;
      const i = pixelPos * 4;
      const dist = Math.abs(data[i] - targetR)
        + Math.abs(data[i + 1] - targetG)
        + Math.abs(data[i + 2] - targetB);
      return dist <= tolerance;
    };

    const stack = [[startX, startY]];
    while (stack.length > 0) {
      const [sx, y] = stack.pop();
      let x = sx;
      let rowOffset = y * w;

      while (x >= 0 && matches(rowOffset + x)) x -= 1;
      x += 1;

      let reachAbove = false;
      let reachBelow = false;

      while (x < w && matches(rowOffset + x)) {
        const p = rowOffset + x;
        visited[p] = 1;
        const i = p * 4;
        data[i] = fillR;
        data[i + 1] = fillG;
        data[i + 2] = fillB;
        data[i + 3] = 255;

        if (y > 0) {
          if (matches(p - w)) {
            if (!reachAbove) {
              stack.push([x, y - 1]);
              reachAbove = true;
            }
          } else {
            reachAbove = false;
          }
        }

        if (y < h - 1) {
          if (matches(p + w)) {
            if (!reachBelow) {
              stack.push([x, y + 1]);
              reachBelow = true;
            }
          } else {
            reachBelow = false;
          }
        }

        x += 1;
      }
    }

    this.ctx.putImageData(imageData, 0, 0);
  }

  /**
   * Replays an incoming live action from the server.
   */
  applyRemoteAction(action, remoteLastPoints) {
    if (!action) return;
    if (action.type === 'fill') {
      this.applyFill(action.x, action.y, action.color);
      return;
    }
    const pts = action.points || [];
    if (pts.length === 0) return;

    const strokeColor = action.type === 'eraser' ? BACKGROUND_COLOR : action.color;
    const prev = remoteLastPoints ? remoteLastPoints.get(action.strokeId) : null;
    if (prev && !action.isStart) {
      this.drawPoints([prev, ...pts], strokeColor, action.size);
    } else {
      this.drawPoints(pts, strokeColor, action.size);
    }

    if (remoteLastPoints) {
      if (action.isEnd) {
        remoteLastPoints.delete(action.strokeId);
      } else {
        remoteLastPoints.set(action.strokeId, pts[pts.length - 1]);
      }
    }
  }

  /**
   * Clears the canvas and replays the entire authoritative history.
   */
  replayHistory(history = []) {
    this.clearLocal();
    for (const action of history) {
      if (action.type === 'fill') {
        this.applyFill(action.x, action.y, action.color);
      } else {
        const strokeColor = action.type === 'eraser' ? BACKGROUND_COLOR : action.color;
        this.drawPoints(action.points, strokeColor, action.size);
      }
    }
  }
}
