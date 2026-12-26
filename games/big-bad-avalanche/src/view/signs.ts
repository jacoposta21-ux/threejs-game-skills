import * as THREE from 'three';

/** A resort sign with live text, drawn to a small canvas. */
export class Sign {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly cv = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private key = '';

  constructor() {
    this.cv.width = 512;
    this.cv.height = 288;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 288 / 512), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, fog: false, toneMapped: false }));
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  draw(top: string, big: string, bg: string, icon: 'ok' | 'no' | 'flag'): void {
    const key = `${top}|${big}|${bg}|${icon}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.cv.getContext('2d')!;
    g.clearRect(0, 0, 512, 288);
    const rr = (x: number, y: number, w: number, h: number, r: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    rr(6, 12, 500, 268, 34, '#16233f');
    rr(20, 26, 472, 240, 24, '#ffffff');
    rr(30, 36, 452, 220, 18, bg);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.fillStyle = 'rgba(255,255,255,.96)';
    g.font = '44px "Titan One", sans-serif';
    g.fillText(top, 256, 78);
    g.font = `${big.length > 5 ? 100 : 128}px "Titan One", sans-serif`;
    const w = g.measureText(big).width;
    const cx = icon === 'flag' ? 256 : 256 - 44;
    g.lineWidth = 16;
    g.strokeStyle = '#16233f';
    g.strokeText(big, cx, 176);
    g.fillStyle = '#ffffff';
    g.fillText(big, cx, 176);
    if (icon !== 'flag') {
      const ix = Math.min(430, cx + w / 2 + 62);
      g.lineWidth = 20;
      g.lineCap = 'round';
      const path = (): void => {
        g.beginPath();
        if (icon === 'ok') { g.moveTo(ix - 26, 178); g.lineTo(ix - 6, 200); g.lineTo(ix + 30, 152); }
        else { g.moveTo(ix - 24, 154); g.lineTo(ix + 24, 200); g.moveTo(ix + 24, 154); g.lineTo(ix - 24, 200); }
        g.stroke();
      };
      g.strokeStyle = '#16233f'; g.lineWidth = 32; path();
      g.strokeStyle = '#ffffff'; g.lineWidth = 16; path();
    }
    this.tex.needsUpdate = true;
  }
}
