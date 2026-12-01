import * as THREE from 'three';

export function createArenaTextures() {
  // 1. Sàn đấu chiến thuật có lưới tọa độ và độ nhám nhẹ
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fCtx = floorCanvas.getContext('2d')!;

  fCtx.fillStyle = '#141e30';
  fCtx.fillRect(0, 0, 512, 512);

  // Nhiễu hạt nhẹ chống đơn điệu
  for (let i = 0; i < 2400; i++) {
    fCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.08)';
    fCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }

  // Ô gạch lớn & đường chỉ kỹ thuật
  fCtx.strokeStyle = '#24344d';
  fCtx.lineWidth = 4;
  fCtx.strokeRect(0, 0, 512, 512);

  fCtx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  fCtx.lineWidth = 2;
  fCtx.beginPath();
  fCtx.moveTo(256, 0);
  fCtx.lineTo(256, 512);
  fCtx.moveTo(0, 256);
  fCtx.lineTo(512, 256);
  fCtx.stroke();

  // Điểm giao nhau góc ô
  fCtx.fillStyle = 'rgba(56, 189, 248, 0.35)';
  fCtx.fillRect(252, 252, 8, 8);

  const floorTex = new THREE.CanvasTexture(floorCanvas);
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(16, 16);
  floorTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Tường đấu trường có dải đèn neon định hướng
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 512;
  wallCanvas.height = 512;
  const wCtx = wallCanvas.getContext('2d')!;

  wCtx.fillStyle = '#1e293b';
  wCtx.fillRect(0, 0, 512, 512);

  // Các tấm giáp tường
  wCtx.fillStyle = '#273549';
  wCtx.fillRect(16, 16, 224, 480);
  wCtx.fillRect(272, 16, 224, 480);

  wCtx.strokeStyle = '#0f172a';
  wCtx.lineWidth = 6;
  wCtx.strokeRect(16, 16, 224, 480);
  wCtx.strokeRect(272, 16, 224, 480);

  // Dải sáng năng lượng ngang tầm mắt
  wCtx.fillStyle = '#0ea5e9';
  wCtx.fillRect(16, 246, 480, 10);

  const wallTex = new THREE.CanvasTexture(wallCanvas);
  wallTex.wrapS = THREE.RepeatWrapping;
  wallTex.wrapT = THREE.ClampToEdgeWrapping;
  wallTex.colorSpace = THREE.SRGBColorSpace;

  // 3. Thùng tiếp tế quân sự
  const crateCanvas = document.createElement('canvas');
  crateCanvas.width = 256;
  crateCanvas.height = 256;
  const cCtx = crateCanvas.getContext('2d')!;

  cCtx.fillStyle = '#334155';
  cCtx.fillRect(0, 0, 256, 256);

  cCtx.strokeStyle = '#f59e0b';
  cCtx.lineWidth = 10;
  cCtx.strokeRect(10, 10, 236, 236);

  cCtx.strokeStyle = '#1e293b';
  cCtx.lineWidth = 8;
  cCtx.beginPath();
  cCtx.moveTo(16, 16);
  cCtx.lineTo(240, 240);
  cCtx.moveTo(240, 16);
  cCtx.lineTo(16, 240);
  cCtx.stroke();

  const crateTex = new THREE.CanvasTexture(crateCanvas);
  crateTex.colorSpace = THREE.SRGBColorSpace;

  return { floorTex, wallTex, crateTex };
}