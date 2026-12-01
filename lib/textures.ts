import * as THREE from 'three';

function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX = 1,
  repeatY = 1
) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 2;
  return tex;
}

export function createArenaTextures() {
  // 1. Sàn đấu trường công nghệ (tối màu dễ nhìn địch + đường kẻ sáng)
  const floorTex = makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#162032';
    ctx.fillRect(0, 0, s, s);

    ctx.strokeStyle = '#25354f';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, s - 3, s - 3);

    ctx.fillStyle = '#1e2c44';
    ctx.fillRect(16, 16, s - 32, s - 32);

    ctx.fillStyle = '#38bdf8';
    ctx.globalAlpha = 0.25;
    ctx.fillRect(0, 0, 6, 6);
  }, 20, 20);

  // 2. Tường bê tông giáp kim loại có dải đèn neon nhẹ
  const wallTex = makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, s, s);

    ctx.fillStyle = '#475569';
    ctx.fillRect(6, 6, s - 12, s - 28);

    // Dải đèn định hướng ở chân tường
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(0, s - 14, s, 4);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, s, s);
  }, 2, 1);

  // 3. Thùng gỗ chiến thuật
  const crateTex = makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#b45309';
    ctx.fillRect(0, 0, s, s);

    ctx.fillStyle = '#92400e';
    ctx.fillRect(10, 10, s - 20, s - 20);

    // Thanh giằng chéo
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, s - 10, s - 10);
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(s - 10, s - 10);
    ctx.stroke();
  }, 1, 1);

  return { floorTex, wallTex, crateTex };
}