import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function detectSoftwareGl(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ||
      (canvas.getContext("webgl") as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return false;
    const renderer = String(
      gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || ""
    );
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      renderer
    );
  } catch {
    return false;
  }
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createStoneTexture(
  baseHex = "#2a3040",
  mortarHex = "#161924",
  repeatX = 2,
  repeatY = 2
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, 256, 256);

  const rows = 5;
  const cols = 4;
  const h = 256 / rows;
  const w = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : w / 2;
    for (let c = -1; c <= cols; c++) {
      const shade = ((r * 7 + c * 13) % 7) - 3;
      ctx.fillStyle = baseHex;
      ctx.fillRect(c * w + offset + 2.5, r * h + 2.5, w - 5, h - 5);
      ctx.fillStyle =
        shade > 0
          ? `rgba(255,245,225,${shade * 0.018})`
          : `rgba(8,10,16,${Math.abs(shade) * 0.032})`;
      ctx.fillRect(c * w + offset + 2.5, r * h + 2.5, w - 5, h - 5);
      ctx.fillStyle = "rgba(255,255,255,0.035)";
      ctx.fillRect(c * w + offset + 2.5, r * h + 2.5, w - 5, 2);
    }
  }
  return finalizeTexture(canvas, repeatX, repeatY);
}

export function createCourtyardTileTexture(repeat = 8): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#141722";
  ctx.fillRect(0, 0, 256, 256);

  const step = 64;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = alt ? "#222839" : "#1b202f";
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctx.strokeStyle = "rgba(212, 163, 83, 0.07)";
      ctx.strokeRect(x + 3, y + 3, step - 6, step - 6);
    }
  }
  return finalizeTexture(canvas, repeat, repeat);
}

export function createWoodTexture(
  baseHex = "#4f3624",
  grainHex = "#342216",
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = grainHex;
  ctx.lineWidth = 2;
  for (let i = 0; i < 32; i++) {
    const y = (i / 32) * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      85,
      y + ((i % 3) - 1) * 5,
      170,
      y - ((i % 2) - 0.5) * 5,
      256,
      y
    );
    ctx.stroke();
  }
  return finalizeTexture(canvas, repeatX, repeatY);
}

export function createRoofSlateTexture(repeatX = 3, repeatY = 2): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#191e2b";
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 6;
  const h = 256 / rows;
  const w = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : w / 2;
    for (let c = -1; c <= cols; c++) {
      const tint = (r * 3 + c * 5) % 4;
      ctx.fillStyle =
        tint === 0 ? "#242b3d" : tint === 1 ? "#1e2433" : "#212738";
      ctx.fillRect(c * w + offset + 1.5, r * h + 1.5, w - 3, h - 3);
    }
  }
  return finalizeTexture(canvas, repeatX, repeatY);
}

export function createBlueprintTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#173056";
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "rgba(130, 185, 255, 0.2)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(220, 238, 255, 0.72)";
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 208, 208);
  ctx.beginPath();
  ctx.arc(128, 128, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(42, 128);
  ctx.lineTo(214, 128);
  ctx.moveTo(128, 42);
  ctx.lineTo(128, 214);
  ctx.stroke();

  return finalizeTexture(canvas, 1, 1);
}

export function createStarChartTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512);
  const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 256);
  grad.addColorStop(0, "#1c2752");
  grad.addColorStop(0.6, "#101734");
  grad.addColorStop(1, "#080c1c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric astronomical rings
  ctx.strokeStyle = "rgba(212, 163, 83, 0.32)";
  ctx.lineWidth = 1.5;
  for (const r of [64, 128, 192, 238]) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Deterministic stars & constellations
  for (let i = 0; i < 110; i++) {
    const x = (Math.sin(i * 12.9898) * 0.5 + 0.5) * 480 + 16;
    const y = (Math.cos(i * 78.233) * 0.5 + 0.5) * 480 + 16;
    const size = i % 7 === 0 ? 2.4 : i % 3 === 0 ? 1.6 : 1.0;
    ctx.fillStyle = i % 5 === 0 ? "#f7dca1" : "#cfdfff";
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, 1, 1);
}

export function createLeadedWindowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#4b6091");
  grad.addColorStop(0.55, "#c98b44");
  grad.addColorStop(1, "#e8b366");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "#161922";
  ctx.lineWidth = 5;
  for (let i = -256; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 256, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
  }
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);
  return finalizeTexture(canvas, 1, 1);
}

export function createWovenCarpetTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#521d24";
  ctx.fillRect(0, 0, 256, 256);

  // Gold & sapphire border trim matching medieval stone corridor aesthetic
  ctx.strokeStyle = "#cfa052";
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 232, 232);
  ctx.strokeStyle = "#223b63";
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 26, 204, 204);

  // Repeating geometric medallion motifs
  ctx.strokeStyle = "rgba(218, 178, 102, 0.45)";
  ctx.lineWidth = 3;
  for (let y = 64; y <= 192; y += 64) {
    for (let x = 64; x <= 192; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y - 22);
      ctx.lineTo(x + 22, y);
      ctx.lineTo(x, y + 22);
      ctx.lineTo(x - 22, y);
      ctx.closePath();
      ctx.stroke();
    }
  }
  return finalizeTexture(canvas, 1, 4);
}

export function createDisciplineDiagramTexture(
  kind: "physics" | "chemistry" | "math" | "biology" | "technology"
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = kind === "technology" ? "#102821" : "#1c1a17";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = kind === "technology" ? "#56b888" : "#d4a353";
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.strokeStyle = kind === "technology" ? "#7be3b0" : "#e6dac0";
  ctx.fillStyle = kind === "technology" ? "#7be3b0" : "#e6dac0";
  ctx.lineWidth = 2;

  if (kind === "physics") {
    // Sine wave & electromagnetic field loops
    ctx.beginPath();
    for (let x = 28; x <= 228; x += 4) {
      const y = 110 + Math.sin((x - 28) * 0.06) * 44;
      if (x === 28) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(128, 110, 68, 28, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = "bold 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("E = mc² · F = ma", 128, 206);
  } else if (kind === "chemistry") {
    // Periodic element cells
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        ctx.strokeRect(32 + c * 48, 36 + r * 44, 42, 38);
      }
    }
    ctx.font = "bold 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("H₂O · CO₂ · BONDS", 128, 208);
  } else if (kind === "math") {
    // Geometric compass triangle & circle proof
    ctx.beginPath();
    ctx.arc(128, 106, 56, 0, Math.PI * 2);
    ctx.moveTo(78, 142);
    ctx.lineTo(128, 50);
    ctx.lineTo(178, 142);
    ctx.closePath();
    ctx.stroke();
    ctx.font = "bold 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("a² + b² = c² · ∫ f(x)dx", 128, 208);
  } else if (kind === "biology") {
    // Double helix + botanical leaf curve
    ctx.beginPath();
    for (let y = 38; y <= 168; y += 6) {
      const x1 = 128 + Math.sin(y * 0.09) * 32;
      const x2 = 128 - Math.sin(y * 0.09) * 32;
      ctx.fillRect(x1 - 2, y, 4, 4);
      ctx.fillRect(x2 - 2, y, 4, 4);
      if (y % 18 === 0) {
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
      }
    }
    ctx.stroke();
    ctx.font = "bold 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("CELL · FLORA · ANATOMY", 128, 208);
  } else {
    // Circuit traces & nodes
    for (const [x1, y1, x2, y2] of [
      [40, 60, 120, 60],
      [120, 60, 160, 100],
      [40, 140, 95, 140],
      [95, 140, 135, 100],
      [160, 100, 214, 100],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x1, y1, 5, 0, Math.PI * 2);
      ctx.arc(x2, y2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = "bold 18px monospace";
    ctx.textAlign = "center";
    ctx.fillText("BUS · LOGIC · ARCH", 128, 206);
  }

  return finalizeTexture(canvas, 1, 1);
}

export function createPlaqueTexture(
  title: string,
  subtitle?: string,
  accentHex = "#D4A353"
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#161924";
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 144);

  ctx.fillStyle = "#F7F1E3";
  ctx.font = "bold 40px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title.slice(0, 24), 256, subtitle ? 62 : 82);

  if (subtitle) {
    ctx.fillStyle = "#D4A353";
    ctx.font = "22px sans-serif";
    ctx.fillText(subtitle.slice(0, 36), 256, 114);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createZodiacFloorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512);
  const grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 256);
  grad.addColorStop(0, "#242c4a");
  grad.addColorStop(0.55, "#191f36");
  grad.addColorStop(1, "#121728");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = "#cfa052";
  ctx.lineWidth = 3;
  for (const r of [72, 136, 198, 242]) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(207, 160, 82, 0.42)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 72, 256 + Math.sin(a) * 72);
    ctx.lineTo(256 + Math.cos(a) * 242, 256 + Math.sin(a) * 242);
    ctx.stroke();
  }
  return finalizeTexture(canvas, 1, 1);
}

export function createTimelineInlayTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#3e3932";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "#cfa052";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 0, 236, 256);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.stroke();
  ctx.fillStyle = "#e5be73";
  for (let y = 32; y < 256; y += 64) {
    ctx.beginPath();
    ctx.arc(128, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeRect(48, y - 1, 160, 2);
  }
  return finalizeTexture(canvas, 1, 5);
}

export function createHistoricalMuralTexture(variant: "ages" | "chronicle"): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (variant === "ages") {
    grad.addColorStop(0, "#1d2a49");
    grad.addColorStop(0.55, "#4b3831");
    grad.addColorStop(1, "#2a1f1b");
  } else {
    grad.addColorStop(0, "#243433");
    grad.addColorStop(0.6, "#574333");
    grad.addColorStop(1, "#231a15");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Stylized castle arches, hills & gilded sun/moon motif
  ctx.strokeStyle = "#d4a353";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 240);
  ctx.fillStyle = variant === "ages" ? "#e4b86b" : "#9bd1be";
  ctx.beginPath();
  ctx.arc(128, 72, 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1a171c";
  ctx.beginPath();
  ctx.moveTo(16, 240);
  ctx.lineTo(64, 156);
  ctx.lineTo(118, 198);
  ctx.lineTo(180, 144);
  ctx.lineTo(240, 240);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(212, 163, 83, 0.55)";
  ctx.lineWidth = 2;
  for (const x of [68, 128, 188]) {
    ctx.strokeRect(x - 16, 126, 32, 74);
  }
  return finalizeTexture(canvas, 1, 1);
}

export function createSealedDoorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  ctx.fillStyle = "#2c2420";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "#181412";
  ctx.lineWidth = 6;
  for (let x = 32; x < 256; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  // Iron cross bands & padlock seal
  ctx.fillStyle = "#323846";
  ctx.fillRect(0, 62, 256, 22);
  ctx.fillRect(0, 174, 256, 22);
  ctx.strokeStyle = "#a85143";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(42, 42);
  ctx.lineTo(214, 214);
  ctx.moveTo(214, 42);
  ctx.lineTo(42, 214);
  ctx.stroke();
  return finalizeTexture(canvas, 1, 1);
}

export interface CastleMaterialSet {
  stoneWall: THREE.MeshStandardMaterial;
  roughStoneWall: THREE.MeshStandardMaterial;
  vaultStoneWall: THREE.MeshStandardMaterial;
  travertineWall: THREE.MeshStandardMaterial;
  stoneTrim: THREE.MeshStandardMaterial;
  courtyardFloor: THREE.MeshStandardMaterial;
  roomFloor: THREE.MeshStandardMaterial;
  workshopFloor: THREE.MeshStandardMaterial;
  archiveFloor: THREE.MeshStandardMaterial;
  vaultFloor: THREE.MeshStandardMaterial;
  slateRoof: THREE.MeshStandardMaterial;
  mossGround: THREE.MeshStandardMaterial;
  oakWood: THREE.MeshStandardMaterial;
  darkWalnut: THREE.MeshStandardMaterial;
  velvetRunner: THREE.MeshStandardMaterial;
  wovenCarpet: THREE.MeshStandardMaterial;
  ironWork: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  parchment: THREE.MeshStandardMaterial;
  blueprintMat: THREE.MeshStandardMaterial;
  starChartMat: THREE.MeshStandardMaterial;
  hearthEmber: THREE.MeshStandardMaterial;
  candleFlame: THREE.MeshStandardMaterial;
  condenserGlow: THREE.MeshStandardMaterial;
  leadedWindowMat: THREE.MeshStandardMaterial;
  vaultCeilingMat: THREE.MeshStandardMaterial;
  stainedGlass: THREE.MeshPhysicalMaterial;
  glassSpecimen: THREE.MeshPhysicalMaterial;
  bookCrimson: THREE.MeshStandardMaterial;
  bookEmerald: THREE.MeshStandardMaterial;
  bookSapphire: THREE.MeshStandardMaterial;
  gothicLimestone: THREE.MeshStandardMaterial;
  foundryBrick: THREE.MeshStandardMaterial;
  observatoryMarble: THREE.MeshStandardMaterial;
  vaultBasalt: THREE.MeshStandardMaterial;
  zodiacFloorMat: THREE.MeshStandardMaterial;
  timelineInlayMat: THREE.MeshStandardMaterial;
  muralHistoryMat: THREE.MeshStandardMaterial;
  muralChronicleMat: THREE.MeshStandardMaterial;
  sealedDoorMat: THREE.MeshStandardMaterial;
  physicsBoardMat: THREE.MeshStandardMaterial;
  chemistryBoardMat: THREE.MeshStandardMaterial;
  mathBoardMat: THREE.MeshStandardMaterial;
  biologyBoardMat: THREE.MeshStandardMaterial;
  techBoardMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createCastleMaterials(): CastleMaterialSet {
  const stoneTex = createStoneTexture("#2b3143", "#151923", 3, 2);
  const gothicLimestoneTex = createStoneTexture("#574f45", "#2d2823", 3, 3);
  const foundryBrickTex = createStoneTexture("#302122", "#160f10", 3, 2);
  const roughStoneTex = createStoneTexture("#333845", "#1b1e26", 3, 2);
  const vaultStoneTex = createStoneTexture("#1f242f", "#10131a", 3, 2);
  const vaultBasaltTex = createStoneTexture("#151b26", "#0b0f16", 3, 2);
  const travertineTex = createStoneTexture("#47423a", "#2b2722", 2, 2);
  const floorTex = createCourtyardTileTexture(12);
  const archiveTileTex = createCourtyardTileTexture(6);
  const oakTex = createWoodTexture("#5b3e29", "#382315", 2, 1);
  const walnutTex = createWoodTexture("#362317", "#1e120b", 2, 1);
  const roofTex = createRoofSlateTexture(3, 2);
  const blueprintTex = createBlueprintTexture();
  const starChartTex = createStarChartTexture();
  const zodiacFloorTex = createZodiacFloorTexture();
  const timelineInlayTex = createTimelineInlayTexture();
  const muralHistoryTex = createHistoricalMuralTexture("ages");
  const muralChronicleTex = createHistoricalMuralTexture("chronicle");
  const sealedDoorTex = createSealedDoorTexture();
  const leadedWindowTex = createLeadedWindowTexture();
  const wovenCarpetTex = createWovenCarpetTexture();
  const physicsTex = createDisciplineDiagramTexture("physics");
  const chemistryTex = createDisciplineDiagramTexture("chemistry");
  const mathTex = createDisciplineDiagramTexture("math");
  const biologyTex = createDisciplineDiagramTexture("biology");
  const techTex = createDisciplineDiagramTexture("technology");

  const stoneWall = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.9,
    metalness: 0.04,
  });

  const roughStoneWall = new THREE.MeshStandardMaterial({
    map: roughStoneTex,
    roughness: 0.95,
    metalness: 0.02,
  });

  const vaultStoneWall = new THREE.MeshStandardMaterial({
    map: vaultStoneTex,
    roughness: 0.88,
    metalness: 0.08,
  });

  const travertineWall = new THREE.MeshStandardMaterial({
    map: travertineTex,
    roughness: 0.78,
    metalness: 0.04,
  });

  const stoneTrim = new THREE.MeshStandardMaterial({
    color: "#3b4257",
    roughness: 0.82,
    metalness: 0.06,
  });

  const courtyardFloor = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.84,
    metalness: 0.08,
  });

  const roomFloor = new THREE.MeshStandardMaterial({
    map: oakTex,
    color: "#b89b7e",
    roughness: 0.74,
    metalness: 0.05,
  });

  const workshopFloor = new THREE.MeshStandardMaterial({
    map: vaultStoneTex,
    color: "#5b5552",
    roughness: 0.86,
    metalness: 0.14,
  });

  const archiveFloor = new THREE.MeshStandardMaterial({
    map: archiveTileTex,
    color: "#c8bca8",
    roughness: 0.65,
    metalness: 0.08,
  });

  const vaultFloor = new THREE.MeshStandardMaterial({
    map: vaultStoneTex,
    color: "#384152",
    roughness: 0.8,
    metalness: 0.18,
  });

  const slateRoof = new THREE.MeshStandardMaterial({
    map: roofTex,
    roughness: 0.82,
    metalness: 0.12,
  });

  const mossGround = new THREE.MeshStandardMaterial({
    color: "#141923",
    roughness: 0.96,
    metalness: 0.02,
  });

  const oakWood = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.68,
    metalness: 0.04,
  });

  const darkWalnut = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.64,
    metalness: 0.06,
  });

  const velvetRunner = new THREE.MeshStandardMaterial({
    color: "#6b232a",
    roughness: 0.92,
    metalness: 0.02,
  });

  const wovenCarpet = new THREE.MeshStandardMaterial({
    map: wovenCarpetTex,
    roughness: 0.9,
    metalness: 0.03,
  });

  const ironWork = new THREE.MeshStandardMaterial({
    color: "#222734",
    roughness: 0.45,
    metalness: 0.8,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: "#cf9e4e",
    roughness: 0.32,
    metalness: 0.84,
  });

  const copper = new THREE.MeshStandardMaterial({
    color: "#c17145",
    roughness: 0.36,
    metalness: 0.78,
  });

  const parchment = new THREE.MeshStandardMaterial({
    color: "#e6dac0",
    roughness: 0.88,
    metalness: 0.02,
  });

  const blueprintMat = new THREE.MeshStandardMaterial({
    map: blueprintTex,
    roughness: 0.72,
    metalness: 0.04,
  });

  const starChartMat = new THREE.MeshStandardMaterial({
    map: starChartTex,
    emissive: "#1a2552",
    emissiveIntensity: 0.55,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });

  const hearthEmber = new THREE.MeshStandardMaterial({
    color: "#f2833c",
    emissive: "#e05814",
    emissiveIntensity: 1.25,
    roughness: 0.45,
  });

  const candleFlame = new THREE.MeshStandardMaterial({
    color: "#ffd68a",
    emissive: "#f5a442",
    emissiveIntensity: 1.05,
    roughness: 0.25,
  });

  const condenserGlow = new THREE.MeshStandardMaterial({
    color: "#80b4ff",
    emissive: "#4f88e8",
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.2,
  });

  const leadedWindowMat = new THREE.MeshStandardMaterial({
    map: leadedWindowTex,
    emissiveMap: leadedWindowTex,
    emissive: "#ffbe6b",
    emissiveIntensity: 0.48,
    roughness: 0.35,
    metalness: 0.1,
  });

  const vaultCeilingMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    color: "#222736",
    roughness: 0.92,
    metalness: 0.02,
  });

  const stainedGlass = new THREE.MeshPhysicalMaterial({
    color: "#5b71b8",
    emissive: "#3b5194",
    emissiveIntensity: 0.38,
    roughness: 0.2,
    metalness: 0.05,
    transmission: 0.3,
    transparent: true,
    opacity: 0.86,
  });

  const glassSpecimen = new THREE.MeshPhysicalMaterial({
    color: "#9fd6c2",
    roughness: 0.14,
    metalness: 0.05,
    transparent: true,
    opacity: 0.45,
  });

  const bookCrimson = new THREE.MeshStandardMaterial({ color: "#6d2932", roughness: 0.75 });
  const bookEmerald = new THREE.MeshStandardMaterial({ color: "#284d40", roughness: 0.75 });
  const bookSapphire = new THREE.MeshStandardMaterial({ color: "#293c69", roughness: 0.75 });

  const gothicLimestone = new THREE.MeshStandardMaterial({
    map: gothicLimestoneTex,
    roughness: 0.84,
    metalness: 0.04,
  });

  const foundryBrick = new THREE.MeshStandardMaterial({
    map: foundryBrickTex,
    roughness: 0.9,
    metalness: 0.12,
  });

  const observatoryMarble = new THREE.MeshStandardMaterial({
    color: "#1b2238",
    roughness: 0.42,
    metalness: 0.16,
  });

  const vaultBasalt = new THREE.MeshStandardMaterial({
    map: vaultBasaltTex,
    roughness: 0.72,
    metalness: 0.24,
  });

  const zodiacFloorMat = new THREE.MeshStandardMaterial({
    map: zodiacFloorTex,
    roughness: 0.48,
    metalness: 0.18,
  });

  const timelineInlayMat = new THREE.MeshStandardMaterial({
    map: timelineInlayTex,
    roughness: 0.52,
    metalness: 0.14,
  });

  const muralHistoryMat = new THREE.MeshStandardMaterial({
    map: muralHistoryTex,
    roughness: 0.6,
  });

  const muralChronicleMat = new THREE.MeshStandardMaterial({
    map: muralChronicleTex,
    roughness: 0.6,
  });

  const sealedDoorMat = new THREE.MeshStandardMaterial({
    map: sealedDoorTex,
    roughness: 0.78,
    metalness: 0.25,
  });

  const physicsBoardMat = new THREE.MeshStandardMaterial({ map: physicsTex, roughness: 0.65 });
  const chemistryBoardMat = new THREE.MeshStandardMaterial({ map: chemistryTex, roughness: 0.65 });
  const mathBoardMat = new THREE.MeshStandardMaterial({ map: mathTex, roughness: 0.65 });
  const biologyBoardMat = new THREE.MeshStandardMaterial({ map: biologyTex, roughness: 0.65 });
  const techBoardMat = new THREE.MeshStandardMaterial({ map: techTex, roughness: 0.6 });

  const allTextures = [
    stoneTex,
    gothicLimestoneTex,
    foundryBrickTex,
    roughStoneTex,
    vaultStoneTex,
    vaultBasaltTex,
    travertineTex,
    floorTex,
    archiveTileTex,
    oakTex,
    walnutTex,
    roofTex,
    blueprintTex,
    starChartTex,
    zodiacFloorTex,
    timelineInlayTex,
    muralHistoryTex,
    muralChronicleTex,
    sealedDoorTex,
    leadedWindowTex,
    wovenCarpetTex,
    physicsTex,
    chemistryTex,
    mathTex,
    biologyTex,
    techTex,
  ];

  const allMaterials = [
    stoneWall,
    gothicLimestone,
    foundryBrick,
    roughStoneWall,
    vaultStoneWall,
    vaultBasalt,
    travertineWall,
    observatoryMarble,
    stoneTrim,
    courtyardFloor,
    roomFloor,
    workshopFloor,
    archiveFloor,
    vaultFloor,
    slateRoof,
    mossGround,
    oakWood,
    darkWalnut,
    velvetRunner,
    wovenCarpet,
    ironWork,
    brass,
    copper,
    parchment,
    blueprintMat,
    starChartMat,
    zodiacFloorMat,
    timelineInlayMat,
    muralHistoryMat,
    muralChronicleMat,
    sealedDoorMat,
    hearthEmber,
    candleFlame,
    condenserGlow,
    leadedWindowMat,
    vaultCeilingMat,
    stainedGlass,
    glassSpecimen,
    bookCrimson,
    bookEmerald,
    bookSapphire,
    physicsBoardMat,
    chemistryBoardMat,
    mathBoardMat,
    biologyBoardMat,
    techBoardMat,
  ];

  return {
    stoneWall,
    gothicLimestone,
    foundryBrick,
    roughStoneWall,
    vaultStoneWall,
    vaultBasalt,
    travertineWall,
    observatoryMarble,
    stoneTrim,
    courtyardFloor,
    roomFloor,
    workshopFloor,
    archiveFloor,
    vaultFloor,
    slateRoof,
    mossGround,
    oakWood,
    darkWalnut,
    velvetRunner,
    wovenCarpet,
    ironWork,
    brass,
    copper,
    parchment,
    blueprintMat,
    starChartMat,
    zodiacFloorMat,
    timelineInlayMat,
    muralHistoryMat,
    muralChronicleMat,
    sealedDoorMat,
    hearthEmber,
    candleFlame,
    condenserGlow,
    leadedWindowMat,
    vaultCeilingMat,
    stainedGlass,
    glassSpecimen,
    bookCrimson,
    bookEmerald,
    bookSapphire,
    physicsBoardMat,
    chemistryBoardMat,
    mathBoardMat,
    biologyBoardMat,
    techBoardMat,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
      allMaterials.forEach((m) => m.dispose());
    },
  };
}

export function applyCastleEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene
): () => void {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;
  return () => {
    scene.environment = null;
    envTex.dispose();
    pmrem.dispose();
  };
}

export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}
