export function siteCoordinates(site, east, south) {
  const longitudeScale = 111320 * Math.cos(site.lat * Math.PI / 180);
  return [site.lat - south / 111320, site.lon + east / longitudeScale];
}

export function contourSegments(terrain, interval = 5) {
  if (!terrain) return [];
  const {size, radius, values} = terrain;
  const minimum = Math.min(...values), maximum = Math.max(...values);
  const segments = [];
  const spacing = 2 * radius / (size - 1);
  for (let level = Math.ceil(minimum / interval) * interval; level < maximum; level += interval) {
    for (let row = 0; row < size - 1; row++) {
      for (let column = 0; column < size - 1; column++) {
        const corners = [[column,row], [column+1,row], [column+1,row+1], [column,row+1]];
        const intersections = [];
        for (let i = 0; i < 4; i++) {
          const [x1,z1] = corners[i], [x2,z2] = corners[(i+1)%4];
          const a = values[z1*size+x1], b = values[z2*size+x2];
          if ((a < level) === (b < level)) continue;
          const fraction = (level-a)/(b-a);
          intersections.push([(x1+(x2-x1)*fraction)*spacing-radius,
            (z1+(z2-z1)*fraction)*spacing-radius]);
        }
        if (intersections.length === 4) {
          const average = corners.reduce((total,[x,z])=>total+values[z*size+x],0)/4;
          if ((average < level) === (values[row*size+column] < level)) intersections.push(intersections.shift());
        }
        for (let index=0; index+1<intersections.length; index+=2) {
          const [a,b] = intersections.slice(index,index+2);
          if (Math.hypot(a[0]-b[0],a[1]-b[1])>.001) segments.push({level,points:[a,b]});
        }
      }
    }
  }
  return segments;
}

export function siteLandmarks(site, targetId) {
  if (!site) return [];
  const marks = [];
  const names = new Set();
  for (const feature of [...site.buildings, ...site.facilities, ...site.roads]) {
    const name = feature.name;
    if (feature.id === targetId || !name || names.has(name) || !/[\s\p{Lu}\p{Script=Hangul}]/u.test(name)) continue;
    const points = feature.points;
    const [x,z] = feature.point || (points && (feature.height ?
      points.slice(0,-1).reduce(([x,z],p)=>[x+p[0]/(points.length-1),z+p[1]/(points.length-1)],[0,0]) :
      points.reduce((a,b)=>Math.hypot(...a)<Math.hypot(...b)?a:b))) || [];
    if (!(Math.hypot(x,z) <= site.radius)) continue;
    const kind = feature.height ? 'building' : feature.point ? 'place' : 'road';
    names.add(name);
    marks.push({name,x,z,kind,id:feature.id,height:feature.height,distance:Math.hypot(x,z)});
  }
  const preferred = marks.filter(mark=>mark.kind!=='road').sort((a,b)=>a.distance-b.distance).slice(0,3);
  const nearbyRoad = marks.filter(mark=>mark.kind==='road').sort((a,b)=>a.distance-b.distance)[0];
  if (nearbyRoad) preferred.push(nearbyRoad);
  return preferred;
}

