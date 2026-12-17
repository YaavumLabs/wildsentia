/** Frame a sphere around both recorded positions inside the unobscured canvas.
 * The director sits to the left on desktop and below the frame on smaller screens.
 * A marker needs room above and below its world-space anchor. */
export function directorFrame(width: number, height: number, fov: number, gap: number) {
  const stacked = width <= 960;
  const offsetX = stacked ? 0 : -Math.min(210, width * 0.17);
  const offsetY = stacked ? height * 0.26 : 0;
  const cx = width / 2 - offsetX;
  const cy = height / 2 - offsetY;
  const left = stacked ? 0 : width * 0.03 + 386;
  const bottom = stacked ? height * 0.51 : height;
  const room = Math.max(12, Math.min(cx - left, width - cx, cy, bottom - cy) - 32);
  const halfAngle = Math.atan((2 * room * Math.tan((fov * Math.PI) / 360)) / height);
  return { offsetX, offsetY, distance: Math.max(6, (gap / 2 + 0.8) / Math.sin(halfAngle)) };
}
