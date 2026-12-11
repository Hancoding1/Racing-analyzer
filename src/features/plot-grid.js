// 그래프 배경의 격자선과 테두리를 그린다.

export function paintPlotGrid(ctx, left, top, right, bottom, enabled = true) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  if (enabled) {
    ctx.strokeStyle = "#58677980";
    ctx.beginPath();
    for (let k = 1; k < 4; k++) {
      const x = left + ((right - left) * k) / 4,
        y = top + ((bottom - top) * k) / 4;
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "#8496ad";
  ctx.strokeRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
  ctx.restore();
}
