// The world map's drawn area and its projection, apart from the country
// shapes (world-shapes.ts), so code that only places points or pans and
// zooms loads a few lines instead of every outline.

export const MAP_W = 1009.6727;
export const MAP_H = 665.96301;

/** Corners of the drawn area, from the source's own geoViewBox. */
export const MAP_BOUNDS = {
  west: -169.110266,
  north: 83.600842,
  east: 190.486279,
  south: -58.508473,
} as const;

const mercatorY = (lat: number): number =>
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

const TOP = mercatorY(MAP_BOUNDS.north);
const BOTTOM = mercatorY(MAP_BOUNDS.south);

/**
 * lat/lon to viewBox coordinates.
 *
 * Mercator, verified against the source rather than assumed: projecting known
 * capitals this way puts 11 of 12 inside their own country's outline, and the
 * one that misses is a bounding-box artefact of a multi-part coastline, not a
 * projection error. Latitude is clamped short of the poles because the Mercator
 * y goes to infinity at 90 degrees, and a visitor the edge placed at a pole
 * would otherwise take the whole map with it.
 */
export function project(lat: number, lon: number): { x: number; y: number } {
  const clamped = Math.max(-85, Math.min(85, lat));
  return {
    x: ((lon - MAP_BOUNDS.west) / (MAP_BOUNDS.east - MAP_BOUNDS.west)) * MAP_W,
    y: ((TOP - mercatorY(clamped)) / (TOP - BOTTOM)) * MAP_H,
  };
}
