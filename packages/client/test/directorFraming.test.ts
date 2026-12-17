import { expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { directorFrame } from '../src/directorFraming.js';

it.each([
  [375, 812],
  [768, 960],
  [961, 720],
  [1200, 784],
  [1920, 900],
])('keeps both markers clear of the panel at %i × %i', (width, height) => {
  const camera = new PerspectiveCamera(50, width / height, 0.3, 12000);
  for (const gap of [0.3, 10, 137, 350]) {
    const { offsetX, offsetY, distance } = directorFrame(width, height, 50, gap);
    camera.setViewOffset(width, height, offsetX, offsetY, width, height);
    camera.position.set(0, distance * Math.sin(0.55), distance * Math.cos(0.55));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    for (let i = 0; i < 24; i++) {
      const p = new Vector3((Math.sin(i) * gap) / 2, 0, (Math.cos(i) * gap) / 2).project(camera);
      const x = ((1 + p.x) * width) / 2,
        y = ((1 - p.y) * height) / 2;
      expect(x).toBeGreaterThan((width <= 960 ? 0 : width * 0.03 + 386) + 31);
      expect(x).toBeLessThan(width - 31);
      expect(y).toBeGreaterThan(31);
      expect(y).toBeLessThan((width <= 960 ? height * 0.51 : height) - 31);
    }
  }
});
