import { CylinderGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, type CanvasTexture } from "three";

// The brain in a jar that was kept in the flyer stand's right-hand cupboard until the fortune
// teller moved in (December 2026). Not used; kept as it was. `standard`, `paint` and `plane` are
// StationScene.tsx's own. It turned slowly in its jar, in the animation loop:
//   brain.rotation.y = Math.sin(t * 0.35) * 0.9;
//   brain.position.y = 0.21 + Math.sin(t * 1.1) * 0.012;
type Helpers = {
  standard: (color: string, roughness?: number, map?: CanvasTexture) => MeshStandardMaterial;
  paint: (width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => CanvasTexture;
  plane: (w: number, h: number, material: MeshStandardMaterial, x?: number, y?: number, z?: number) => Mesh;
};

export function buildBrainJar({ standard, paint, plane }: Helpers) {
  // What's kept in the right-hand cupboard: a brain in a jar. It glows a little, enough to be
  // seen by in the dark in there, and it turns slowly in whatever it's kept in
  const jar = new Group();
  jar.position.set(0.42, 0.08, 0.02);
  const jarIron = standard("#2b2a28", 0.5);
  jar.add(new Mesh(new CylinderGeometry(0.135, 0.145, 0.03, 20), jarIron).translateY(0.015)); // its foot
  jar.add(new Mesh(new CylinderGeometry(0.12, 0.125, 0.035, 20), jarIron).translateY(0.395)); // its lid
  jar.add(new Mesh(new CylinderGeometry(0.03, 0.04, 0.03, 12), jarIron).translateY(0.425));
  const pickle = new Mesh(
    new CylinderGeometry(0.118, 0.118, 0.33, 24),
    new MeshBasicMaterial({ color: "#7fd66a", transparent: true, opacity: 0.22, depthWrite: false, fog: false })
  );
  pickle.position.y = 0.2;
  pickle.renderOrder = 1;
  const brainSkin = standard(
    "#ffffff",
    0.6,
    paint(128, 128, (ctx, w, h) => {
      ctx.fillStyle = "#e7a1a9";
      ctx.fillRect(0, 0, w, h);
      // (its folds: rows of little loops, each row a shade darker in its furrows)
      ctx.strokeStyle = "#a85a6b";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      for (let row = 0; row < 9; row += 1) {
        ctx.beginPath();
        for (let x = -8; x <= w + 8; x += 4) {
          const y = 8 + row * 14 + Math.sin(x * 0.33 + row * 1.9) * 5 + Math.sin(x * 0.11 + row) * 3;
          if (x === -8) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    })
  );
  brainSkin.emissive = new Color("#6e2f3c");
  brainSkin.emissiveIntensity = 0.9;
  const brain = new Group();
  brain.position.y = 0.21;
  [-1, 1].forEach((side) => {
    const half = new Mesh(new SphereGeometry(0.058, 16, 12), brainSkin);
    half.scale.set(0.78, 0.86, 1.2);
    half.position.x = side * 0.036;
    brain.add(half);
  });
  const hind = new Mesh(new SphereGeometry(0.034, 12, 10), brainSkin); // the little one at the back
  hind.scale.set(1.5, 0.8, 1);
  hind.position.set(0, -0.04, -0.045);
  brain.add(hind);
  const stem = new Mesh(new CylinderGeometry(0.014, 0.01, 0.07, 8), brainSkin);
  stem.position.set(0, -0.075, -0.03);
  stem.rotation.x = -0.3;
  brain.add(stem);
  jar.add(brain);
  jar.add(pickle);
  // The glass, and a strip of a label gone brown
  const glass = new Mesh(
    new CylinderGeometry(0.125, 0.125, 0.35, 24, 1, true),
    new MeshStandardMaterial({ color: "#cfe8d8", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false })
  );
  glass.position.y = 0.205;
  glass.renderOrder = 2;
  jar.add(glass);
  const label = plane(
    0.11,
    0.05,
    standard(
      "#ffffff",
      0.9,
      paint(110, 50, (ctx, w, h) => {
        ctx.fillStyle = "#d8c9a0";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#5a4630";
        ctx.strokeRect(3, 3, w - 6, h - 6);
        ctx.fillStyle = "#3a2a1c";
        ctx.font = "italic 700 20px Georgia, serif";
        ctx.textAlign = "center";
        ctx.fillText("SPARE", w / 2, 32);
      })
    ),
    0,
    0.075,
    0.127
  );
  jar.add(label);
  return { jar, brain };
}
