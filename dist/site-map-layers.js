import {MapKit as L} from './kakao-adapter.js';
import {contourSegments,siteCoordinates,siteLandmarks} from './site-context.js';

export class SiteMapLayers {
  constructor(map) {
    this.map=map;
    this.layers=[];
  }
  clear() {
    for (const layer of this.layers) layer.remove();
    this.layers=[];
  }
  frame(site) {
    const extent=site.radius*1.08;
    this.map.fitBounds(L.bounds([siteCoordinates(site,-extent,-extent),siteCoordinates(site,extent,extent)]));
  }
  draw(site, {terrain, context, targetId}) {
    this.clear();
    if (!site) return;
    const point=([x,z])=>siteCoordinates(site,x,z);
    const add=layer=>this.layers.push(layer.addTo(this.map));
    const at=[site.lat,site.lon];
    const perimeter=Array.from({length:65},(_,i)=>{
      const angle=i*Math.PI/32;
      return point([Math.sin(angle)*site.radius,Math.cos(angle)*site.radius]);
    });
    add(L.polyline(perimeter,{color:'#2563EB',weight:1.5,opacity:.55,dashArray:'6 5',interactive:false}));
    if (context) {
      for (const road of site.roads) {
        add(L.polyline(road.points.map(point),{color:'#475569',weight:1.6,opacity:.55,interactive:false}));
      }
      const features=site.buildings.map(building=>({
        type:'Feature',geometry:{type:'Polygon',coordinates:[building.points.map(p=>point(p).reverse())]}
      }));
      add(L.geoJSON({type:'FeatureCollection',features},{
        style:{color:'#334155',weight:1,fillColor:'#94A3B8',fillOpacity:.28,interactive:false}
      }));
    }
    if (terrain) {
      const segments=contourSegments(site.terrain);
      const labeled=new Set();
      for (const {level,points} of segments) {
        if (points.every(p=>Math.hypot(...p)>site.radius*1.12)) continue;
        add(L.polyline(points.map(point),{
          color:level%10===0?'#925021':'#ae754b',weight:level%10===0?2:1.2,interactive:false
        }));
        if (level%10===0 && !labeled.has(level) && Math.hypot(...points[0])<site.radius*.88) {
          add(L.textLabel(point(points[0]),level+' m','contour-label'));
          labeled.add(level);
        }
      }
    }
    if (context) {
      siteLandmarks(site,targetId).forEach((mark,index)=>
        add(L.textLabel(point([mark.x,mark.z]),(index+1)+' '+mark.name,'landmark-label')));
    }
    add(L.textLabel(at,'선택 위치','origin-label'));
  }
}

