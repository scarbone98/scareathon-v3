import { AdditiveBlending, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, type CanvasTexture, type Material, type MeshStandardMaterial } from "three";

// The Tiki Bar's door as it was until the fortune teller's cupboard was given one to match
// (December 2026). Not used; kept as it was. The helpers are StationScene.tsx's own.
type Helpers = {
  standard: (color: string, roughness?: number, map?: CanvasTexture) => MeshStandardMaterial;
  paint: (width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => CanvasTexture;
  plane: (w: number, h: number, material: Material, x?: number, y?: number, z?: number) => Mesh;
  box: (w: number, h: number, d: number, material: Material, x?: number, y?: number, z?: number) => Mesh;
  opens: (thing: Group, kind: "drawer" | "door") => Group;
  glowTexture: () => CanvasTexture;
};

// The way into the Tiki Bar: a small door on the left-hand cupboard of the events stand. Woven
// rattan in a frame of lashed bamboo, with warm light behind it coming faintly through the gaps in
// the weave, and leaking out round its edges and on to the floor. It's 0.6 by 0.53 m,
// hung on its left edge, with the light behind it; tapped, it swings open and you go through
// (see `goThrough` in the scene, and `goToTikiBar` in page.tsx)
export function buildTikiDoor({ standard, paint, plane, box, opens, glowTexture }: Helpers) {
  const group = new Group();
  const [W, H] = [0.6, 0.53];
  const door = new Group();
  door.position.x = -W / 2;
  // The weave, over and under in broad bands of three canes each, big enough to be made out from
  // across the platform. Drawn twice over: the rattan, and as what lets the light through
  const [across, down, band] = [99, 88, 11];
  const weave = (ctx: CanvasRenderingContext2D, light: boolean) => {
    ctx.fillStyle = light ? "#000000" : "#3a1f0c";
    ctx.fillRect(0, 0, across, down);
    for (let row = 0; row < down / band; row += 1)
      for (let column = 0; column < across / band; column += 1) {
        const [x, y] = [column * band, row * band];
        if (light) {
          // (a chink at each corner where four bands meet)
          ctx.fillStyle = "#c8701e";
          ctx.fillRect(x - 1, y - 1, 3, 3);
          continue;
        }
        const lying = (row + column) % 2 === 0;
        // Each band is a little proud in the middle, and dips dark under its neighbours at its ends
        const cane = (at: number, from: number, long: number, colour: string) => {
          ctx.fillStyle = colour;
          if (lying) ctx.fillRect(x + from, y + at, long, 2);
          else ctx.fillRect(x + at, y + from, 2, long);
        };
        [1, 4, 7].forEach((at, i) => {
          cane(at, 0, band, lying ? "#8a5a26" : "#63391a");
          cane(at, 2, band - 4, lying ? ["#dcae62", "#d0a055", "#c08f48"][i] : ["#a8713a", "#9c6630", "#8c5828"][i]);
        });
      }
  };
  const rattan = standard("#ffffff", 0.8, paint(across, down, (ctx) => weave(ctx, false)));
  rattan.emissiveMap = paint(across, down, (ctx) => weave(ctx, true));
  rattan.emissive = new Color("#ffffff");
  rattan.emissiveIntensity = 1;
  const plank = standard("#5a3519", 0.9);
  door.add(box(W, H, 0.02, plank, W / 2, 0, 0));
  door.add(plane(W - 0.04, H - 0.04, rattan, W / 2, 0, 0.011));
  door.add(box(0.025, 0.07, 0.03, standard("#b08a3a", 0.35), W - 0.085, 0.02, 0.026)); // its handle
  // The bamboo round it, a pole to a side, ringed at its joints, and rope at the corners
  const bamboo = standard("#ffffff", 0.6, paint(8, 64, (ctx, w, h) => {
    ctx.fillStyle = "#c9a253";
    ctx.fillRect(0, 0, w, h);
    [14, 36, 57].forEach((y) => {
      ctx.fillStyle = "#e6cc86";
      ctx.fillRect(0, y - 2, w, 2);
      ctx.fillStyle = "#6e4d1e";
      ctx.fillRect(0, y, w, 2);
    });
  }));
  const rope = standard("#8a6a3c", 1);
  const pole = (length: number, x: number, y: number, flat: boolean) => {
    const mesh = new Mesh(new CylinderGeometry(0.021, 0.021, length, 10), bamboo);
    mesh.position.set(x, y, flat ? 0.02 : 0.026);
    if (flat) mesh.rotation.z = Math.PI / 2;
    door.add(mesh);
  };
  [1, -1].forEach((side) => {
    pole(W, W / 2, side * (H / 2 - 0.021), true);
    pole(H, W / 2 + side * (W / 2 - 0.021), 0, false);
    [1, -1].forEach((up) => door.add(box(0.05, 0.05, 0.05, rope, W / 2 + side * (W / 2 - 0.021), up * (H / 2 - 0.021), 0.026)));
  });
  door.userData.swing = -1;
  // (tapped, it doesn't stay to be shut again: it's gone through)
  door.userData.leadsTo = "tikibar";
  group.add(opens(door, "door"));

  // What's behind it: warm light, filling the opening
  group.add(
    plane(
      W + 0.028,
      H + 0.028,
      new MeshBasicMaterial({
        fog: false,
        map: paint(64, 64, (ctx, w, h) => {
          const warm = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.7);
          warm.addColorStop(0, "#ffd48a");
          warm.addColorStop(1, "#ff9a3a");
          ctx.fillStyle = warm;
          ctx.fillRect(0, 0, w, h);
        }),
      }),
      0,
      0,
      -0.013
    )
  );
  // ...and what gets out: over the wood round it, and on the floor in front
  const spill = new MeshBasicMaterial({ map: glowTexture(), color: "#ff9a3a", transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, fog: false });
  group.add(plane(1.15, 1.0, spill, 0, 0, -0.012));
  const onFloor = plane(1.1, 0.7, spill, 0, -0.355, 0.3);
  onFloor.rotation.x = -Math.PI / 2;
  group.add(onFloor);
  group.userData.spill = spill;
  return group;
}
