import { BoxGeometry, CircleGeometry, type CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry } from "three";

// Retired (not used anywhere): the station's clock until December 2026, a round one with a
// face on two sides, replaced by the four-faced one (../stationClock.ts). Kept as it was.
const standard = (color: string, roughness = 1) => new MeshStandardMaterial({ color, roughness });
const box = (w: number, h: number, d: number, material: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
};

// (it went in the lockers' group, its hanger at x -1.3)
export function buildOneFacedClock(clockFace: CanvasTexture) {
  const hanger = new Group();
  const iron = standard("#1c1a17", 0.5);
  const wallZ = -0.25; // the wall, in the lockers' own space
  const armY = 3.62; // high up, just under the canopy
  const out = 0.55; // how far the clock hangs out from the wall
  hanger.add(box(0.16, 0.36, 0.03, iron, 0, armY - 0.1, wallZ + 0.015)); // the plate on the wall
  hanger.add(box(0.035, 0.035, out + 0.05, iron, 0, armY, wallZ + (out + 0.05) / 2)); // the arm
  const brace = box(0.03, 0.03, 0.5, iron, 0, armY - 0.18, wallZ + 0.2); // the diagonal brace
  brace.rotation.x = 0.75;
  hanger.add(brace);
  // Scrolls, curling under the arm
  [[0.14, 0.07], [0.33, 0.055]].forEach(([z, r]) => {
    const curl = new Mesh(new TorusGeometry(r, 0.012, 6, 16, Math.PI * 1.5), iron);
    curl.rotation.y = Math.PI / 2;
    curl.position.set(0, armY - r - 0.01, wallZ + z);
    hanger.add(curl);
  });
  hanger.add(box(0.02, 0.1, 0.02, iron, 0, armY - 0.07, wallZ + out)); // the rod it hangs from
  const clock = new Group();
  clock.position.set(0, armY - 0.47, wallZ + out);
  clock.rotation.y = Math.PI / 2; // face across the platform, not out from the wall
  const rim = new Mesh(new CylinderGeometry(0.34, 0.34, 0.09, 32), standard("#2a1d14", 0.6));
  rim.rotation.x = Math.PI / 2;
  clock.add(rim);
  [0.047, -0.047].forEach((z) => {
    const face = new Mesh(new CircleGeometry(0.3, 32), new MeshBasicMaterial({ map: clockFace, color: "#d8d0bc" }));
    face.position.z = z;
    if (z < 0) face.rotation.y = Math.PI;
    clock.add(face);
  });
  clock.add(new Mesh(new SphereGeometry(0.03, 8, 6), iron).translateY(0.36));
  hanger.add(clock);
  return hanger;
}
