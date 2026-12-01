import { CircleGeometry, type CanvasTexture, Group, Mesh, MeshBasicMaterial, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { WINTER_META } from "./christmasMeta.ts";

// The station's clock: a square case of iron and brass hung from a scrolled bracket, a dial on
// each of its four sides. The case is a Blender model (art/station/build_winter.py ->
// public/models/StationClock.glb); the dials are one picture of the real time (`face`, which
// StationScene repaints each minute), so all four always agree. Its origin is on the wall, at
// the height of the bracket's arm. It's up all year; the ribbon on it in December is the
// Christmas decorations' (christmas.ts). The one it replaced is in retired/oneFacedClock.ts.
const MODEL = "/models/StationClock.glb";

export function buildStationClock(face: CanvasTexture) {
  const clock = new Group();
  new GLTFLoader().load(
    MODEL,
    (gltf) => {
      const { out, mid, half, dial } = WINTER_META.clock;
      const parts: Object3D[] = [...gltf.scene.children];
      const geometry = new CircleGeometry(dial + 0.002, 32);
      const material = new MeshBasicMaterial({ map: face, color: "#e2dac6" });
      for (let side = 0; side < 4; side += 1) {
        // (turned round to each side, so each reads the right way round to whoever faces it)
        const turn = (side * Math.PI) / 2;
        const one = new Mesh(geometry, material);
        one.name = "ClockDial";
        one.position.set(Math.sin(turn) * (half + 0.003), mid, out + Math.cos(turn) * (half + 0.003));
        one.rotation.y = turn;
        parts.push(one);
      }
      clock.add(...parts);
    },
    undefined,
    (error) => console.error("[station] the clock's model didn't load", error)
  );
  return clock;
}
