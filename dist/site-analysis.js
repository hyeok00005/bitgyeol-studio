import {elevation} from './site-model.js';

const radians = Math.PI / 180;
const bearings = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const direction = angle => bearings[Math.round(angle / 45) % 8];
const bearing = (x, z) => (Math.atan2(x, -z) / radians + 360) % 360;
const metres = value => Number(value.toFixed(1));
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

function edges(points) {
  return points.slice(1).map((point, index) => [points[index], point]);
}

function closestPoint([a, b]) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length = dx * dx + dz * dz;
  const fraction = length ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dz) / length)) : 0;
  const x = a[0] + fraction * dx, z = a[1] + fraction * dz;
  return {distance: Math.hypot(x, z), bearing: bearing(x, z)};
}

function containsOrigin(points) {
  let inside = false;
  for (const [[x1, z1], [x2, z2]] of edges(points)) {
    if ((z1 > 0) !== (z2 > 0) && x1 - z1 * (x2 - x1) / (z2 - z1) > 0) inside = !inside;
  }
  return inside;
}

function rayDistance(points, angle) {
  const ray = [Math.sin(angle * radians), -Math.cos(angle * radians)];
  let nearest = Infinity;
  for (const [start, end] of edges(points)) {
    const edge = [end[0] - start[0], end[1] - start[1]];
    const denominator = cross(ray, edge);
    if (Math.abs(denominator) < 1e-8) continue;
    const distance = cross(start, edge) / denominator;
    const fraction = cross(start, ray) / denominator;
    if (distance > 0 && fraction >= 0 && fraction <= 1) nearest = Math.min(nearest, distance);
  }
  return nearest;
}

export function summarizeSite(site, selection, sunSamples, heights = {}, targetId = '') {
  const nearby = [];
  let containingBuildings = 0;
  for (const building of site.buildings) {
    const points = building.points;
    const nearest = edges(points).map(closestPoint).reduce((a, b) => a.distance < b.distance ? a : b);
    if (building.id === targetId || containsOrigin(points) || nearest.distance < .01) {
      containingBuildings += 1;
      continue;
    }
    if (nearest.distance > site.radius) continue;
    const center = points.reduce(([x, z], point) => [x + point[0], z + point[1]], [0, 0])
      .map(sum => sum / points.length);
    nearby.push({...building, ...nearest, top: (heights[building.id] || building.height)
      + elevation(site, ...center), height: heights[building.id] || building.height,
      heightSource: heights[building.id] ? '사용자 보정' : building.heightSource});
  }
  nearby.sort((a, b) => a.distance - b.distance);
  const nearestRoad = site.roads.map(road => {
    const nearest = edges(road.points).map(closestPoint).reduce((a, b) => a.distance < b.distance ? a : b);
    return {...nearest, name: road.name};
  }).filter(road => road.distance <= site.radius).sort((a, b) => a.distance - b.distance)[0];
  const terrain = site.terrain;
  const mapAvailable = Boolean(site.mapSource);
  const duringDay = sunSamples.map(({hour, az, alt}) => {
    const sample = {hour, altitude: metres(alt), direction: direction(az), state: 'unknown'};
    if (alt <= 0) return {...sample, state: 'night'};
    if (!mapAvailable || !nearby.length) return sample;
    let obstruction = null;
    for (const building of nearby) {
      const distance = rayDistance(building.points, az);
      if (distance > site.radius) continue;
      const angle = Math.atan2(building.top - 1.5, distance) / radians;
      if (angle >= alt && (!obstruction || angle > obstruction.angle)) {
        obstruction = {name: building.name, angle};
      }
    }
    return obstruction ? {...sample, state: 'blocked', building: obstruction.name}
      : {...sample, state: 'open'};
  });
  return {
    mapAvailable, containingBuildings, count: nearby.length,
    estimated: nearby.filter(b => !['높이 태그', '사용자 보정'].includes(b.heightSource)).length,
    nearest: nearby.slice(0, 3).map(b => ({
      name: b.name, metres: metres(b.distance), direction: direction(b.bearing),
      height: metres(b.height), source: b.heightSource
    })),
    road: nearestRoad && {name: nearestRoad.name, metres: metres(nearestRoad.distance),
      direction: nearestRoad.distance > 1 ? direction(nearestRoad.bearing) : ''},
    altitude: terrain ? metres(terrain.values[Math.floor(terrain.values.length / 2)]) : null,
    relief: terrain ? metres(Math.max(...terrain.values) - Math.min(...terrain.values)) : null,
    area: selection?.area > 0 ? metres(selection.area) : null,
    boundary: selection?.kind === 'official' ? 'VWorld 연속지적도' :
      selection?.geometry ? '임시 또는 가져온 경계' : '위치만 선택',
    sun: duringDay
  };
}

