import { paint } from "../halloween.ts";

// Retired (not used anywhere): the first Christmas's paper snowflake, replaced by the folded and
// cut ones in ChristmasWinter.glb. Kept as it was.
// A paper snowflake, cut out: six arms with little branches, white on clear
export function paperSnowflake() {
  return paint(128, 128, (ctx, w) => {
    ctx.clearRect(0, 0, w, w);
    const c = w / 2;
    ctx.strokeStyle = "#f4f6fa";
    ctx.lineCap = "round";
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2;
      const ex = Math.cos(a);
      const ey = Math.sin(a);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + ex * c * 0.9, c + ey * c * 0.9);
      ctx.stroke();
      ctx.lineWidth = 6;
      [0.4, 0.65].forEach((along) => {
        const bx = c + ex * c * along;
        const by = c + ey * c * along;
        [-1, 1].forEach((side) => {
          const b = a + side * 0.8;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(b) * c * 0.26, by + Math.sin(b) * c * 0.26);
          ctx.stroke();
        });
      });
    }
    ctx.fillStyle = "#f4f6fa";
    ctx.beginPath();
    ctx.arc(c, c, 12, 0, Math.PI * 2);
    ctx.fill();
  });
}
