// Polygon editing uses this small adapter to render through the official Kakao SDK.
let K=null,active=null;
class Bounds {
  constructor(points=[]){this.points=points}
  extend(p){this.points.push(p);return this}
  isValid(){return this.points.length>0}
  getWest(){return Math.min(...this.points.map(p=>p[1]))}
  getEast(){return Math.max(...this.points.map(p=>p[1]))}
  getSouth(){return Math.min(...this.points.map(p=>p[0]))}
  getNorth(){return Math.max(...this.points.map(p=>p[0]))}
  getCenter(){return{lat:(this.getSouth()+this.getNorth())/2,lng:(this.getWest()+this.getEast())/2}}
  pad(){return this}
  native(){const b=new K.LatLngBounds();this.points.forEach(p=>b.extend(new K.LatLng(...p)));return b}
}
class MapAdapter {
  constructor(id){this.container=document.getElementById(id);this.center=[37.5663,126.9779];this.zoom=18;this.layers=new Set;this.handlers=[];active=this;
    this.fallback=window.L.map(this.container,{maxZoom:19});
    this.baseTile=window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,noWrap:true,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(this.fallback);
    fetch('/api/vworld-status').then(r=>r.ok?r.json():null).then(st=>{
      if(st?.configured && this.fallback){
        this.baseTile?.remove();
        this.baseTile=window.L.tileLayer('/api/vworld-tile/Base/{z}/{y}/{x}.png',{
          maxZoom:19,noWrap:true,attribution:'&copy; VWorld 국토교통부'
        }).addTo(this.fallback);
      }
    }).catch(()=>{});}
  setView(center,zoom){this.center=center;this.zoom=zoom;this.native?.setCenter(new K.LatLng(...center));this.native?.setLevel(21-zoom);this.fallback?.setView(center,zoom);return this}
  on(event,fn){this.handlers.push([event,fn]);if(this.native)this.bind(event,fn);else this.fallback.on(event,fn);return this}
  bind(event,fn){K.event.addListener(this.native,event,e=>fn({latlng:e?.latLng?{lat:e.latLng.getLat(),lng:e.latLng.getLng()}:null}))}
  getBounds(){const b=this.native?this.native.getBounds():this.fallback.getBounds();if(!this.native)return new Bounds([[b.getSouth(),b.getWest()],[b.getNorth(),b.getEast()]]);return new Bounds([[b.getSouthWest().getLat(),b.getSouthWest().getLng()],[b.getNorthEast().getLat(),b.getNorthEast().getLng()]])}
  getZoom(){return this.native?21-this.native.getLevel():this.fallback.getZoom()}
  getContainer(){return this.container}
  fitBounds(b){if(b.isValid()){if(this.native)this.native.setBounds(b.native());else this.fallback.fitBounds(b.points,{maxZoom:19})}return this}
  invalidateSize(){if(this.native){const c=this.native.getCenter();this.native.relayout();this.native.setCenter(c)}else this.fallback.invalidateSize()}
  initialize(){
    if(this.native)return;
    const current=this.fallback.getCenter();
    this.center=[current.lat,current.lng];
    this.zoom=this.fallback.getZoom();
    this.fallback.remove();
    this.fallback=null;
    this.container.replaceChildren();this.native=new K.Map(this.container,{center:new K.LatLng(...this.center),level:21-this.zoom});this.native.addControl(new K.MapTypeControl(),K.ControlPosition.TOPRIGHT);this.native.addControl(new K.ZoomControl(),K.ControlPosition.RIGHT);this.handlers.forEach(([e,fn])=>this.bind(e,fn));this.layers.forEach(l=>l.render());}
}
function style(s={}){return{strokeColor:s.color||'#bd7f37',strokeWeight:s.weight??1.5,strokeOpacity:s.opacity??1,fillColor:s.fillColor||'#f4e1bc',fillOpacity:s.fillOpacity??.1,strokeStyle:s.dashArray?'dash':'solid'}}
class Layer {
  constructor(type,data,options={}){this.type=type;this.data=data;this.options=options;this.objects=[];this.handlers=[]}
  addTo(map){this.map=map;map.layers.add(this);this.render();return this}
  remove(){this.objects.forEach(o=>o.setMap?o.setMap(null):o.remove());this.objects=[];this.tooltip?.setMap(null);this.map?.layers.delete(this);return this}
  setStyle(s){Object.assign(this.options,s);this.objects.forEach(o=>o.setOptions?o.setOptions(style(this.options)):o.setStyle(this.options));return this}
  setLatLng(p){this.data=p;this.objects.forEach(o=>{if(o.setLatLng)o.setLatLng(p);else o.setPosition(new K.LatLng(...p))});return this}
  bindTooltip(element){this.label=element;return this}
  on(event,fn){this.handlers.push([event,fn]);return this}
  bounds(){if(this.type==='circle')return new Bounds([this.data]);const points=[];const walk=p=>{if(typeof p[0]==='number')points.push([p[1],p[0]]);else p.forEach(walk)};if(this.type==='polygon')walk(this.data.coordinates);else this.data.forEach(p=>points.push(p));return new Bounds(points)}
  render(){this.objects.forEach(o=>o.setMap?o.setMap(null):o.remove());this.objects=[];
    if(this.type==='label'){
      const content=document.createElement('span');
      content.className='site-map-label '+this.options.className;
      content.textContent=this.options.text;
      if(this.map.fallback){
        const icon=window.L.divIcon({className:'site-label-icon',html:content,iconSize:[0,0]});
        this.objects=[window.L.marker(this.data,{icon,interactive:false,keyboard:false}).addTo(this.map.fallback)];
      }else if(this.map.native){
        this.objects=[new K.CustomOverlay({map:this.map.native,position:new K.LatLng(...this.data),content,yAnchor:1})];
      }
      return;
    }
    if(this.map?.fallback){
      const leaflet=window.L, options={...this.options,bubblingMouseEvents:false};
      const layer=this.type==='circle'?leaflet.circleMarker(this.data,options):
        this.type==='line'?leaflet.polyline(this.data,options):leaflet.geoJSON(this.data,{...options,style:options});
      this.handlers.forEach(([name,fn])=>layer.on(name,fn));
      if(this.label)layer.bindTooltip(this.label);
      this.objects=[layer.addTo(this.map.fallback)];
      return;
    }
    if(!this.map?.native)return;const map=this.map.native;if(this.type==='circle')this.objects=[new K.Circle({map,center:new K.LatLng(...this.data),radius:2.5,strokeColor:'#2c718e',strokeWeight:2,fillColor:'#2c718e',fillOpacity:1})];else if(this.type==='line')this.objects=[new K.Polyline({map,path:this.data.map(p=>new K.LatLng(...p)),...style(this.options)})];else{const polys=this.data.type==='Polygon'?[this.data.coordinates]:this.data.coordinates;this.objects=polys.map(poly=>new K.Polygon({map,path:poly.map(r=>r.map(p=>new K.LatLng(p[1],p[0]))),...style(this.options)}))}this.objects.forEach(o=>{this.handlers.forEach(([event,fn])=>K.event.addListener(o,event,e=>{K.event.preventMap();fn({latlng:e?.latLng?{lat:e.latLng.getLat(),lng:e.latLng.getLng()}:null})}));if(this.label){K.event.addListener(o,'mouseover',()=>{this.tooltip?.setMap(null);const c=this.bounds().getCenter();this.tooltip=new K.CustomOverlay({map,position:new K.LatLng(c.lat,c.lng),content:this.label,yAnchor:1.5})});K.event.addListener(o,'mouseout',()=>this.tooltip?.setMap(null))}})}
}
class Group {
  constructor(input,options={}){const features=input.type==='FeatureCollection'?input.features:input.type==='Feature'?[input]:[{geometry:input}];this.children=features.map(f=>{const layer=new Layer('polygon',f.geometry,typeof options.style==='function'?options.style(f):options.style);options.onEachFeature?.(f,layer);return layer})}
  addTo(map){this.children.forEach(l=>l.addTo(map));return this}
  remove(){this.children.forEach(l=>l.remove());return this}
  getBounds(){return new Bounds(this.children.flatMap(l=>l.bounds().points))}
}
export const MapKit={bounds:points=>new Bounds(points),textLabel:(point,text,className)=>new Layer('label',point,{text,className}),map:id=>new MapAdapter(id),circleMarker:(p,o)=>new Layer('circle',p,o),polyline:(p,o)=>new Layer('line',p,o),geoJSON:(g,o)=>new Group(g,o),DomEvent:{stopPropagation:()=>K?.event.preventMap()},control:{scale:()=>({addTo:()=>{}})}};
let sdkLoad=null;
export async function connectKakao(key){if(!key)throw Error('카카오 JavaScript 키를 연결하세요.');if(K){active?.initialize();return}if(!sdkLoad)sdkLoad=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey='+encodeURIComponent(key);const timer=setTimeout(()=>reject(Error('카카오맵 연결 시간이 초과됐습니다. 앱 키와 등록 도메인, Maps 사용 설정을 확인하세요.')),15000);script.onload=()=>{if(!window.kakao?.maps?.load){clearTimeout(timer);sdkLoad=null;script.remove();return reject(Error('카카오맵 SDK를 불러오지 못했습니다. JavaScript 키와 도메인을 확인하세요.'))}window.kakao.maps.load(()=>{clearTimeout(timer);K=window.kakao.maps;resolve()})};script.onerror=()=>{clearTimeout(timer);sdkLoad=null;script.remove();reject(Error('카카오맵 SDK 요청이 실패했습니다. 키·도메인·네트워크를 확인하세요.'))};document.head.append(script)});try{await sdkLoad;active?.initialize()}catch(e){sdkLoad=null;throw e}}
export function setMapType(type){if(!active?.native)return;active.native.setMapTypeId(type==='sky'?K.MapTypeId.HYBRID:K.MapTypeId.ROADMAP)}
export function setDistrict(enabled){if(!active?.native)return;active.native[enabled?'addOverlayMapTypeId':'removeOverlayMapTypeId'](K.MapTypeId.USE_DISTRICT)}
export const kakaoReady = () => Boolean(active?.native);
export async function searchKakao(query){if(!K)throw Error('먼저 카카오맵 JavaScript 키를 연결하세요.');query=query.trim();if(query.length<2)throw Error('주소 또는 장소를 두 글자 이상 입력하세요.');const call=fn=>new Promise((resolve,reject)=>fn((data,status)=>{if(status===K.services.Status.OK)resolve(data);else if(status===K.services.Status.ZERO_RESULT)resolve([]);else reject(Error('카카오 검색 요청이 실패했습니다. Maps 사용 설정·서비스 권한을 확인하세요.'))}));const addresses=await call(cb=>new K.services.Geocoder().addressSearch(query,cb));if(addresses.length)return{results:addresses.slice(0,8).map(d=>({lat:Number(d.y),lon:Number(d.x),label:d.road_address?.address_name||d.address_name})),source:'Kakao 주소 검색'};const places=await call(cb=>new K.services.Places().keywordSearch(query,cb));return{results:places.slice(0,8).map(d=>({lat:Number(d.y),lon:Number(d.x),label:[d.place_name,d.road_address_name||d.address_name].filter(Boolean).join(' · ')})),source:'Kakao 장소 검색'}}

