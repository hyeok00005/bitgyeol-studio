import {siteLandmarks} from './site-context.js';
import {showSiteAnalysis} from './site-analysis-view.js';
import * as T from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {PlanEditor} from './plan-editor.js';
import {makeSite,elevation,disposeGroup} from './site-model.js';
import {ParcelMap} from './parcel-map.js';

const $=id=>document.getElementById(id),STORAGE='bitgyeol-workbench-v5';
let s={step:0,address:'',lat:37.5663,lon:126.9779,radius:150,use:'공동 작업실',planWidth:20,height:3.2,sill:.8,top:2.6,wallWidth:.18,north:0,roof:true,time:14,date:'2026-03-21',dim:60,lights:false,fixture:'pendant',offsetX:0,offsetZ:0,floorLevel:0,siteVisible:true,contours:true,targetId:'',heights:{},plan:null,site:null,parcelSelection:null};
try{const old=JSON.parse(localStorage.getItem(STORAGE));if(old?.version===3)Object.assign(s,old.settings)}catch{}
let source=null,pdfSource=null,pdfPages=1,analyzeToken=0,analyzeTimer,siteToken=0,playing=false,mode='3d',focus='model',inspect=false,watchTimer=null;
let parcelMap=null, terrainLabels=[];
const titles=['지도에서 건물 위치를 선택하세요.','도면의 선을, 나의 공간으로.','도시의 그림자까지 함께.','벽 안에서 머무는 빛.','현재 공간을 이어서 작업하세요.'];
const stages=['주소·필지 선택','도면·공간 확인','주변과 햇빛','조명 배치','저장·내보내기'];
function toast(t){$('toast').textContent=t;$('toast').style.display='block';clearTimeout(window.toaster);window.toaster=setTimeout(()=>$('toast').style.display='none',5000)}
function status(id,t){$(id).textContent=t}
function clamp(n,min,max){return Math.max(min,Math.min(max,n))}
function download(data,name,type){const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1200)}
async function api(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(body?45000:65000)});let data;try{data=await r.json()}catch{throw Error('로컬 앱 서버가 필요합니다. 빛결 실행.cmd로 열어주세요.')}if(!r.ok||data.error)throw Error(data.error||'요청 실패');return data}
function stage(i){if(i>0&&!s.parcelSelection?.confirmed)return toast('필지를 선택해 대지를 확정하거나 위치만 확정하세요.');s.step=clamp(i,0,4);document.body.dataset.step=String(s.step);$('title').textContent=titles[s.step];$('eyebrow').textContent=stages[s.step];document.querySelectorAll('[data-step]').forEach(el=>el.hidden=+el.dataset.step!==s.step);const comparison=s.step===2;document.querySelector('.viewer').classList.toggle('site-comparison',comparison);$('mapArea').hidden=s.step!==0&&!comparison;$('openTerrain').hidden=comparison;if(comparison)focus='site';else if(s.step>0)focus='model';$('modelArea').hidden=s.step===0;$('editorSection').hidden=s.step===0||!s.plan;$('modelTag').textContent=s.step===0?(s.parcelSelection?.confirmed?'선택한 설계 대지':'지도에서 시작하기'):s.plan?'내 도면 · 실시간 초안':'샘플 공간';$('steps').innerHTML='';stages.forEach((t,j)=>{const b=document.createElement('button'),n=document.createElement('i');n.textContent=j+1;b.append(n,document.createTextNode(t));b.className=j===s.step?'chosen':'';b.onclick=()=>stage(j);$('steps').append(b)});$('next').textContent=s.step===0?'도면·모델 작업으로':s.step===4?'처음 단계':'다음 단계';updateHandoff();if(s.step===0||comparison)parcelMap?.resize();if(s.step===1&&s.plan)editor.draw();if(s.step>0)view(mode,focus);refresh()}

let scene,renderer,camera,controls,root,siteGroup,ground,sun,sky,wallMeshes=[],lampObjects=[],modelMeshes=[],dimensions={w:10,d:8},probe=null;
const selectedMaterial=()=>new T.MeshStandardMaterial({color:0xf8f9f7,roughness:1});
function addBox(w,h,d,x,y,z,hidden=false,color=0xf8f9f7){if(Math.min(w,h,d)<.001)return null;const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,roughness:1}));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;if(hidden){m.material.transparent=true;m.material.opacity=0;m.material.colorWrite=false;m.material.depthWrite=false;m.receiveShadow=false}root.add(m);modelMeshes.push(m);return m}
function mapped(u,v){if(!s.plan)return[(u-.5)*10,(v-.5)*8];const p=s.plan,[a,b,c,d]=p.crop,scale=s.planWidth/((c-a)*p.width);return[(u-(a+c)/2)*p.width*scale,(v-(b+d)/2)*p.height*scale]}
function sampleWalls(){return[
  {x1:0,y1:0,x2:1,y2:0,kind:'wall'}, {x1:0,y1:0,x2:0,y2:1,kind:'wall'}, {x1:1,y1:0,x2:1,y2:1,kind:'window'},
  ...[0,.25,.5,.75].map(x=>({x1:x,y1:1,x2:x+.25,y2:1,kind:'window'})),
  {x1:.65,y1:0,x2:.65,y2:.35,kind:'wall'}];}
function wallSegment(w){const a=mapped(w.x1,w.y1),b=mapped(w.x2,w.y2),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<.03)return;const yaw=-Math.atan2(dz,dx),cx=(a[0]+b[0])/2,cz=(a[1]+b[1])/2;
  const piece=(length,height,localX,y)=>{const m=addBox(length,height,s.wallWidth,cx+Math.cos(yaw)*localX,y,cz-Math.sin(yaw)*localX);if(m){m.rotation.y=yaw;wallMeshes.push(m)}};
  if(w.kind==='window'){piece(len,s.sill,0,s.sill/2);piece(len,s.height-s.top,0,(s.height+s.top)/2);piece(Math.min(.12,len/8),s.top-s.sill,-len/2+.04,(s.top+s.sill)/2);piece(Math.min(.12,len/8),s.top-s.sill,len/2-.04,(s.top+s.sill)/2)}
  else piece(len,s.height,0,s.height/2);
}
function build(){if(!scene)return;disposeGroup(scene,root);root=new T.Group();scene.add(root);wallMeshes=[];lampObjects=[];modelMeshes=[];dimensions=s.plan?{w:s.planWidth,d:s.planWidth*(s.plan.crop[3]-s.plan.crop[1])*s.plan.height/((s.plan.crop[2]-s.plan.crop[0])*s.plan.width)}:{w:10,d:8};
  const floor=addBox(dimensions.w,.14,dimensions.d,0,-.07,0);floor.userData.floor=true;(s.plan?.walls||sampleWalls()).forEach(wallSegment);
  if(s.roof){const roof=addBox(dimensions.w,.12,dimensions.d,0,s.height+.06,0,true);wallMeshes.push(roof)}
  const lamps=s.plan?(s.plan.lamps||[]):[{u:.3,v:.4},{u:.8,v:.55}];
  lamps.slice(0,8).forEach((p,i)=>{let[x,z]=mapped(p.u,p.v),y=s.fixture==='pendant'?s.height-.35:s.fixture==='floor'?1.35:1.7;const fixture=addBox(.18,.1,.18,x,y,z,false,0x54778b);if(s.fixture==='floor')addBox(.035,y,.035,x,y/2,z,false,0x5f7583);const light=new T.PointLight(0xffd5a0,0,Math.max(dimensions.w,dimensions.d)*2,2);light.position.set(x,y-.13,z);light.castShadow=true;light.shadow.mapSize.set(512,512);light.shadow.camera.near=.05;light.shadow.camera.far=light.distance;light.shadow.bias=-.00005;light.shadow.normalBias=.008;root.add(light);lampObjects.push({light,fixture,u:p.u,v:p.v,index:i})});
  $('modelName').textContent=s.plan?s.plan.name:'샘플 작업실';$('modelInfo').textContent=`${dimensions.w.toFixed(1)} × ${dimensions.d.toFixed(1)} m · 벽 ${s.plan?.walls.length||sampleWalls().length}개 · 창 ${s.plan?.walls.filter(w=>w.kind==='window').length||(!s.plan?5:0)}개`;$('watermark').textContent=s.plan?'이미지 선분으로 만든 초안 · 벽·창 확인 필요':'도면을 올리면 이 샘플 대신 모델링합니다';$('modelTag').textContent=s.plan?'내 도면 · 실시간 초안':'샘플 공간';root.updateMatrixWorld();refresh();
}
function rebuildSite(){disposeGroup(scene,siteGroup);siteGroup=makeSite(s.site,s);if(s.parcelSelection?.geometry){for(const poly of s.parcelSelection.geometry.coordinates)for(const ring of poly){const points=ring.map(p=>{const x=(p[0]-s.lon)*111320*Math.cos(s.lat*Math.PI/180),z=-(p[1]-s.lat)*111320;return new T.Vector3(x,elevation(s.site,x,z)+.1,z)});siteGroup.add(new T.Line(new T.BufferGeometry().setFromPoints(points),new T.LineBasicMaterial({color:s.parcelSelection.kind==='official'?0xdb3544:0xe18c2d})))}}siteGroup.visible=s.siteVisible;scene.add(siteGroup);ground.visible=!s.siteVisible||!s.site;syncTerrainLabels();refresh()}
function solar(hour=s.time){const date=new Date(s.date+'T12:00:00Z'),n=(date-Date.UTC(date.getUTCFullYear(),0,0))/864e5,g=2*Math.PI/365*(n-1+(hour-12)/24),eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g)),dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g),ha=(hour*60+eq+4*s.lon-540)/4*Math.PI/180-Math.PI,lat=s.lat*Math.PI/180;const east=-Math.cos(dec)*Math.sin(ha),up=Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(ha),north=Math.cos(lat)*Math.sin(dec)-Math.sin(lat)*Math.cos(dec)*Math.cos(ha);return{east,up,north,alt:Math.asin(clamp(up,-1,1))*180/Math.PI,az:(Math.atan2(east,north)*180/Math.PI+360)%360}}
function refresh(){if(!root)return;root.visible=focus!=='site';root.rotation.y=s.north*Math.PI/180;root.position.set(s.offsetX,(s.siteVisible?elevation(s.site,s.offsetX,s.offsetZ):0)+s.floorLevel,s.offsetZ);root.updateMatrixWorld(true);const p=solar(),r=Math.max(50,s.siteVisible&&s.site?s.site.radius+100:Math.max(dimensions.w,dimensions.d)*2);sun.target.position.set(s.offsetX,root.position.y,s.offsetZ);sun.position.set(s.offsetX+p.east*r*3,root.position.y+p.up*r*3,s.offsetZ-p.north*r*3);sun.target.updateMatrixWorld();sun.intensity=p.up>0?3.8:0;sun.color.set(p.alt<15?0xffd2a5:0xfff4df);sky.intensity=p.up>0?.75:.025;Object.assign(sun.shadow.camera,{left:-r,right:r,top:r,bottom:-r,far:r*7,near:.1});sun.shadow.camera.updateProjectionMatrix();lampObjects.forEach(l=>{l.light.intensity=s.lights?s.dim*2.5:0;l.fixture.material.emissive.set(s.lights?0xffc366:0);l.fixture.material.emissiveIntensity=s.dim/100});if(siteGroup)siteGroup.visible=s.siteVisible;
  $('clock').textContent=String(Math.floor(s.time)).padStart(2,'0')+':'+String(Math.round(s.time%1*60)).padStart(2,'0');$('time').value=s.time;$('date').value=s.date;status('sunStatus',p.up>0?'태양 고도 '+p.alt.toFixed(0)+'°':'해가 진 시간');status('sunAngles',`고도 ${p.alt.toFixed(1)}° · 방위각 ${p.az.toFixed(1)}°\n한국 표준시 (UTC+9)`);status('northOut',s.north+'°');$('lights').textContent=s.lights?'조명 끄기':'조명 켜기';status('estimate',`조명 ${lampObjects.length}개 × 12 W · 조광 ${s.lights?s.dim:0}% → ${(lampObjects.length*12*(s.lights?s.dim/100:0)).toFixed(1)} W (단순 비례 가정)`);$('mapLink').href=`https://map.kakao.com/link/map/${s.lat},${s.lon}`;render();}
function syncTerrainLabels() {
  const host=$('terrainLabels');
  host.replaceChildren();
  terrainLabels=[];
  if (!s.site) return;
  const {radius}=s.site;
  const references=[
    {name:'선택 위치',x:0,z:0,kind:'origin'},
    {name:'↑ 북쪽',x:0,z:-radius*.84,kind:'north'},
    ...siteLandmarks(s.site,s.targetId).map((item,index)=>({...item,name:(index+1)+' '+item.name}))
  ];
  for (const {name,x,z,kind,height,id} of references) {
    const label=document.createElement('span');
    label.className='terrain-label '+kind;
    label.textContent=name;
    host.append(label);
    const base=elevation(s.site,x,z);
    const top=kind==='building'?(s.heights[id]||height)+2:2;
    terrainLabels.push({position:new T.Vector3(x,base+top,z),label});
  }
}
function render(){
  if(!renderer||!camera)return;
  const siteView=focus==='site'&&s.siteVisible&&Boolean(s.site);
  document.getElementById('modelArea').classList.toggle('showing-terrain',siteView);
  $('terrainLabels').hidden=!siteView;
  $('terrainLocation').hidden=!siteView;
  $('viewport').classList.toggle('terrain-view',siteView);
  if (root) root.visible=focus!=='site';
  if(siteView) {
    $('terrainLocation').textContent=(s.address||'선택 위치')+' · 반경 '+s.site.radius+' m';
    const placed=[];
    camera.updateMatrixWorld();
    for (const {position,label} of terrainLabels) {
      const {x,y,z}=position.clone().project(camera);
      const left=(x+1)*50, top=(1-y)*50;
      const overlaps=placed.some(([a,b])=>Math.abs(a-left)<21&&Math.abs(b-top)<8);
      label.hidden=z < -1 || z > 1 || left < 8 || left > 92 || top < 8 || top > 92 || overlaps;
      if (!label.hidden) {
        label.style.left=left+'%';
        label.style.top=top+'%';
        placed.push([left,top]);
      }
    }
  }
  renderer.render(scene,camera);
}
function view(which=mode,fit=focus){mode=which;focus=fit;if(!renderer)return;controls?.dispose();const aspect=($('viewport').clientWidth||1000)/($('viewport').clientHeight||560),r=fit==='site'&&s.site?s.site.radius*(which==='3d'?Math.max(1.5,1.1/aspect):1.05/Math.min(1,aspect)):Math.max(dimensions.w,dimensions.d)*.85,center=fit==='site'?new T.Vector3():root.position.clone();if(which==='2d'){camera=new T.OrthographicCamera(-r*aspect,r*aspect,r,-r,.1,3000);camera.position.set(center.x,center.y+r*3,center.z+.001);camera.up.set(0,0,-1)}else{camera=new T.PerspectiveCamera(40,aspect,.1,3000);camera.position.copy(center).add(new T.Vector3(r*1.15,r*1.05,r*1.4))}controls=new OrbitControls(camera,renderer.domElement);controls.target.copy(center);controls.enableRotate=which==='3d';controls.maxPolarAngle=Math.PI*.49;controls.minDistance=2;controls.maxDistance=1400;controls.addEventListener('change',render);controls.update();$('two').classList.toggle('chosen',which==='2d');$('three').classList.toggle('chosen',which==='3d');render()}
function occluded(origin,target){const d=target.clone().sub(origin),len=d.length();if(len<.01)return false;const ray=new T.Raycaster(origin,d.normalize(),.04,len-.04),objects=[...wallMeshes,...(s.siteVisible?siteGroup.children.filter(o=>o.isMesh):[])];return ray.intersectObjects(objects,false).some(h=>h.distance<len-.04)}
function probeAt(point){const p=solar(),source=point.clone().add(new T.Vector3(p.east,p.up,-p.north).multiplyScalar(1000)),direct=p.up>0&&!occluded(point,source);const visible=lampObjects.filter(l=>s.lights&&!occluded(point,l.light.getWorldPosition(new T.Vector3()))).length;status('probeStatus',`선택 지점: ${p.up<=0?'야간':direct?'직사광 도달':'태양이 벽·주변 건물에 가려짐'} · 인공조명 ${visible}/${s.lights?lampObjects.length:0}개 직사광 도달. 반사광은 제외합니다.`);if(probe)scene.remove(probe);probe=new T.Mesh(new T.SphereGeometry(.12,12,8),new T.MeshBasicMaterial({color:direct?0xe5a747:0x5588b0}));probe.position.copy(point);scene.add(probe);render();return{direct,visible}}

const editor=new PlanEditor($('planCanvas'),p=>{s.plan=p;build();if(editor.tool==='select'&&editorCropChanged()){queueAnalyze()}},state=>{document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('chosen',b.dataset.tool===state.tool));status('editStatus',state.first?'다른 끝점을 터치하세요.':state.tool==='crop'?'분석영역의 두 모서리를 차례로 터치하세요.':state.tool==='lamp'?'실 안쪽을 터치하면 조명이 배치됩니다. 최대 8개 표시.':state.tool==='wall'?'벽의 두 끝점을 차례로 터치하세요.':state.selected==null?'선을 터치해 선택하세요.':`선 ${state.selected} 선택됨 · 창으로 바꾸거나 삭제할 수 있습니다.`)});
let previousCrop='';function editorCropChanged(){const val=JSON.stringify(s.plan?.crop);const changed=val!==previousCrop;previousCrop=val;return changed}
function setPlan(p){s.plan=p;previousCrop=JSON.stringify(p.crop);$('editorSection').hidden=false;editor.setPlan(p);source={data:p.image.split(',')[1],mime:'image/png'};build();view('3d','model')}
async function analyzeInput(input,crop=[0,0,1,1],name='내 도면'){const token=++analyzeToken;status('fileStatus','도면에서 벽 선분을 추정하고 있습니다…');$('reanalyze').disabled=true;try{const data=await api('/api/analyze',{...input,crop,threshold:+$('threshold').value,minimum:+$('minimum').value,thickness:+$('thickness').value});if(token!==analyzeToken)return;if(input.mime==='application/pdf')pdfPages=data.pages;const p={...data,name,lamps:[]};setPlan(p);status('fileStatus',`${name} · 벽 후보 ${p.walls.length}개. ${p.warning}`);$('pageLabel').hidden=!pdfSource||pdfPages<=1;$('page').max=pdfPages;stage(1);toast(p.walls.length?'도면에 맞춰 모델이 바뀌었습니다. 벽·창·축척을 확인하세요.':'벽 후보를 찾지 못했습니다. 기준을 조절하거나 벽을 직접 추가하세요.')}catch(e){if(token===analyzeToken){status('fileStatus',e.message);toast(e.message)}}finally{if(token===analyzeToken)$('reanalyze').disabled=false}}
function queueAnalyze(){clearTimeout(analyzeTimer);if(!source)return;analyzeTimer=setTimeout(()=>analyzeInput(source,s.plan?.crop||[0,0,1,1],s.plan?.name),500)}
function setupInputs(){const numeric={radius:[60,250],planWidth:[2,150],height:[2.4,12],sill:[0,10],top:[.5,11.8],wallWidth:[.08,.8],north:[-180,180],dim:[0,100],offsetX:[-200,200],offsetZ:[-200,200],floorLevel:[0,150]};$('lat').value=s.lat.toFixed(6);$('lon').value=s.lon.toFixed(6);$('siteDate').value=s.date;for(const k of['address','radius','use','planWidth','height','sill','top','wallWidth','north','roof','dim','fixture','offsetX','offsetZ','floorLevel','siteVisible','contours']){const el=$(k);if(el.type==='checkbox')el.checked=s[k];else el.value=s[k];const change=()=>{let n=el.type==='checkbox'?el.checked:numeric[k]?Number(el.value):el.value;if(numeric[k]){if(!Number.isFinite(n))return;n=clamp(n,...numeric[k])}s[k]=n;s.sill=Math.min(s.sill,s.height-.5);s.top=clamp(s.top,s.sill+.3,s.height-.15);$('sill').value=s.sill;$('top').value=s.top;if(numeric[k])el.value=s[k];if(['height','planWidth','sill','top','wallWidth','roof','fixture'].includes(k))build();if(k==='contours')rebuildSite();if(k==='radius'&&s.parcelSelection?.confirmed)loadSite();refresh()};el.onchange=change;if(el.type==='range')el.oninput=change;}}
async function searchLocation(query){$('search').disabled=true;status('searchStatus','위치 후보를 찾고 있습니다…');$('results').replaceChildren();try{const d=await parcelMap.search(query||$('address').value);if(!d.results.length)status('searchStatus','검색 결과가 없습니다. 도로명 찾기 또는 좌표·현재 위치를 사용하세요.');else status('searchStatus','위치 후보를 선택한 뒤 지도에서 확인하세요. 주소가 같아도 좌표 정확도는 다를 수 있습니다.');d.results.forEach(item=>{const b=document.createElement('button');b.textContent=`${item.label}\n${item.lat.toFixed(6)}, ${item.lon.toFixed(6)}`;b.onclick=()=>{s.address=item.label;$('address').value=s.address;selectLocation(item.lat,item.lon,{keepAddress:true,source:d.source});status('searchStatus',d.source+' · 위치를 선택했습니다.')};$('results').append(b)})}catch(e){status('searchStatus',e.message+' · 좌표나 현재 위치도 사용할 수 있습니다.')}finally{$('search').disabled=false}}
function updateHandoff() {
  const selection=s.parcelSelection;
  const hasDraft=Boolean(parcelMap?.selected.size);
  $('next').disabled=s.step===0&&!selection?.confirmed;
  $('confirmPoint').hidden=!selection||selection.confirmed||hasDraft;
  $('openTerrain').disabled=!selection?.confirmed;
  status('siteHandoff',selection?.confirmed ?
    (selection.kind==='point'?'위치 확정 · 면적 없음':'대지 확정 · '+selection.area.toLocaleString('ko-KR',{maximumFractionDigits:1})+' m²') :
    hasDraft?'필지를 검토한 뒤 대지를 확정하세요.':
    selection?'위치 선택됨 · 필지를 고르거나 위치만 확정하세요.':'먼저 주소를 검색하거나 지도에서 위치를 선택하세요.');
}
function markParcelDraft() {
  if(s.parcelSelection?.confirmed) s.parcelSelection={...s.parcelSelection,confirmed:false};
  updateHandoff();
}
function selectLocation(lat, lon, {pan=true, keepAddress=false, selection=null, source='직접 입력'}={}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -65 || lat > 65 || Math.abs(lon) > 180) {
    return toast('위도 −65~65°, 경도 −180~180° 사이의 좌표를 입력하세요.');
  }
  const moved=s.lat!==lat||s.lon!==lon;
  s.lat=lat; s.lon=lon;
  s.locationSource=selection?(s.locationSource||'필지 선택'):source;
  if(moved){s.offsetX=0;s.offsetZ=0;s.floorLevel=0;for(const key of ['offsetX','offsetZ','floorLevel'])$(key).value=0;}
  if (!keepAddress) { s.address=''; $('address').value=''; $('results').replaceChildren(); }
  $('lat').value=lat.toFixed(6); $('lon').value=lon.toFixed(6);
  s.parcelSelection=selection || {center:{lat,lon},kind:'point',confirmed:false};
  s.heights={}; s.targetId='';
  if (!selection) parcelMap.panToPoint(lat,lon,pan);
  else parcelMap.marker.setLatLng([lat,lon]);
  stage(0);
  loadSite();
}
function updateSiteReport() {
  const report=$('siteReport');
  if (s.site) showSiteAnalysis(report,s.site,s,solar);
  else report.replaceChildren();
}
async function loadSite() {
  const token=++siteToken;
  const {lat,lon,radius}=s;
  s.site=null;
  parcelMap.showSite();
  rebuildSite();
  populateBuildings();
  $('facilities').replaceChildren();
  status('contextSummary','');
  updateSiteReport();
  $('retrySite').hidden=true;
  $('loadSite').disabled=true;
  const message='주변 건물·도로와 지형 고도를 조회하고 있습니다…';
  status('analysisStatus',message);
  status('siteStatus',message);
  try {
    const data=await api('/api/context?'+new URLSearchParams({lat,lon,radius}));
    if (token!==siteToken) return;
    s.site=data;
    parcelMap.showSite(true);
    if(s.step===2&&focus==='site')view(mode,'site');
    const finished=data.mapSource && data.terrain ? '대지 조건 분석 완료' :
      data.mapSource || data.terrain ? '확인 가능한 자료로 분석했습니다.' : '주변 데이터 조회에 실패했습니다.';
    status('analysisStatus',finished);
    status('siteStatus',finished+' · 건물 '+data.buildings.length+'개 · 도로 '+data.roads.length+'개');
    rebuildSite();
    populateBuildings();
    updateSiteReport();
    data.facilities.forEach(f=>{
      const li=document.createElement('li');
      li.textContent=f.name;
      $('facilities').append(li);
    });
  } catch (error) {
    if (token!==siteToken) return;
    status('analysisStatus','대지 조건 조회 실패: '+error.message);
    status('siteStatus','대지 조건 조회 실패: '+error.message);
  } finally {
    if (token===siteToken) {
      $('retrySite').hidden=false;
      $('loadSite').disabled=false;
    }
  }
}
function populateBuildings(){const select=$('building');select.replaceChildren();const first=document.createElement('option');first.value='';first.textContent='건물을 선택하세요';select.append(first);for(const b of s.site?.buildings||[]){let o=document.createElement('option');o.value=b.id;o.textContent=`${b.name} · ${s.heights[b.id]||b.height} m${b.id===s.targetId?' (내 모델 자리)':''}`;select.append(o)}$('buildingHeight').disabled=true;}
function selectBuilding(){const b=s.site?.buildings.find(b=>b.id===$('building').value);$('buildingHeight').disabled=!b;if(!b)return;$('buildingHeight').value=s.heights[b.id]||b.height;status('heightSource',s.heights[b.id]?'사용자 보정 높이':b.heightSource)}
async function postcode(){try{if(!window.kakao?.Postcode&&!window.daum?.Postcode)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';script.onload=resolve;script.onerror=()=>reject(Error('도로명 검색 서비스를 불러오지 못했습니다.'));document.head.append(script)});$('postcodeDialog').showModal();const Postcode=window.kakao?.Postcode||window.daum?.Postcode;new Postcode({oncomplete:data=>{s.address=data.roadAddress||data.address;$('address').value=s.address;$('postcodeDialog').close();status('searchStatus','도로명 주소 입력됨. 위치 검색으로 후보를 확인하세요.');searchLocation(data.roadAddressEnglish||data.addressEnglish||s.address)},width:'100%',height:'100%'}).embed($('postcode'));}catch(e){toast(e.message)}}

function validProject(data){if(![3,5].includes(data.version)||!data.settings)throw Error('빛결 프로젝트 JSON을 선택하세요.');const p=data.settings.plan;if(p){if(!Array.isArray(p.walls)||p.walls.length>1000||!Array.isArray(p.crop)||p.crop.length!==4||!String(p.image).startsWith('data:image/png;base64,'))throw Error('도면 데이터 형식이 올바르지 않습니다.');for(const w of p.walls)for(const k of['x1','x2','y1','y2'])if(!Number.isFinite(w[k])||w[k]<0||w[k]>1)throw Error('도면 좌표가 올바르지 않습니다.')}return data.settings}
function project(){return{version:5,settings:s,units:'metres',note:'Raster line draft; verify walls, windows, scale and surrounding heights.'}}
function exportOBJ(){root.updateMatrixWorld(true);siteGroup.updateMatrixWorld(true);let out=['# Bitgyeol image draft and OSM context; metres'],index=1;for(const group of[root,...(s.siteVisible?[siteGroup]:[])])group.traverse(o=>{if(!o.isMesh||!o.geometry||o.material.opacity===0)return;const geo=o.geometry,ps=geo.attributes.position;out.push('o '+(o.userData.buildingId?'osm_'+o.userData.buildingId:'part_'+index));for(let i=0;i<ps.count;i++){const p=new T.Vector3().fromBufferAttribute(ps,i).applyMatrix4(o.matrixWorld);out.push(`v ${p.x.toFixed(5)} ${(-p.z).toFixed(5)} ${p.y.toFixed(5)}`)}const indices=geo.index;for(let i=0;i<(indices?indices.count:ps.count);i+=3)out.push('f '+[0,1,2].map(j=>index+(indices?indices.getX(i+j):i+j)).join(' '));index+=ps.count});download(out.join('\n'),'bitgyeol-model.obj','text/plain')}

try{scene=new T.Scene();scene.background=new T.Color(0xe9eff3);renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;$('viewport').append(renderer.domElement);sun=new T.DirectionalLight(0xfff4df,3.8);sun.castShadow=true;sun.shadow.mapSize.set(4096,4096);sun.shadow.bias=-.00003;sun.shadow.normalBias=.008;scene.add(sun,sun.target);sky=new T.HemisphereLight(0xe3edf5,0x8d9387,.75);scene.add(sky);ground=new T.Mesh(new T.PlaneGeometry(2500,2500),new T.MeshStandardMaterial({color:0xe0e7e9,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.2;ground.receiveShadow=true;scene.add(ground);siteGroup=new T.Group();scene.add(siteGroup);build();rebuildSite();view();new ResizeObserver(()=>{const v=$('viewport');if(!v.clientWidth||!v.clientHeight)return;renderer.setSize(v.clientWidth,v.clientHeight);if(camera.isPerspectiveCamera)camera.aspect=v.clientWidth/v.clientHeight;else{const h=camera.top;camera.left=-h*v.clientWidth/v.clientHeight;camera.right=-camera.left}camera.updateProjectionMatrix();render()}).observe($('viewport'));$('loading').remove();let pointerStart=null;renderer.domElement.addEventListener('pointerdown',e=>pointerStart=[e.clientX,e.clientY]);renderer.domElement.addEventListener('pointerup',e=>{if(!inspect||!pointerStart||Math.hypot(e.clientX-pointerStart[0],e.clientY-pointerStart[1])>8)return;const r=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);const hits=ray.intersectObjects(modelMeshes.filter(m=>m.userData.floor));if(hits[0])probeAt(hits[0].point.clone().add(new T.Vector3(0,.06,0)))})}catch(e){status('loading','3D를 시작하지 못했습니다. WebGL 지원 브라우저를 사용하세요.');console.error(e)}

setupInputs();
parcelMap=new ParcelMap($('mapArea'),s,
  selection=>selectLocation(selection.center.lat,selection.center.lon,{selection,keepAddress:true}),
  selectLocation,api,toast,markParcelDraft);
if(s.plan){source={data:s.plan.image.split(',')[1],mime:'image/png'};setPlan(s.plan)}
populateBuildings();
stage(0);
if(s.site){
  parcelMap.showSite();
  updateSiteReport();
  status('analysisStatus','저장된 대지 분석 결과입니다.');
  status('siteStatus','저장된 주변 환경 · 건물 '+s.site.buildings.length+'개 · 도로 '+s.site.roads.length+'개');
  $('retrySite').hidden=false;
}
$('useCoordinates').onclick=()=>{
  if(!$('lat').value.trim()||!$('lon').value.trim())return toast('위도와 경도를 모두 입력하세요.');
  selectLocation($('lat').valueAsNumber,$('lon').valueAsNumber);
};
$('confirmPoint').onclick=()=>{
  s.parcelSelection={center:{lat:s.lat,lon:s.lon},kind:'point',confirmed:true,area:null};
  updateHandoff();
  updateSiteReport();
};
$('retrySite').onclick=loadSite;
$('openTerrain').onclick=()=>{stage(2);view('3d','site');parcelMap.resize()};
$('siteDate').onchange=()=>{
  if(!$('siteDate').value)return;
  s.date=$('siteDate').value;
  $('date').value=s.date;
  updateSiteReport();
  refresh();
};
$('next').onclick=()=>stage((s.step+1)%5);$('two').onclick=()=>view('2d');$('three').onclick=()=>view('3d');$('home').onclick=()=>view();$('modelView').onclick=()=>view(mode,'model');$('siteView').onclick=()=>view(mode,'site');$('goEdit').onclick=()=>stage(1);$('time').oninput=()=>{s.time=+$('time').value;refresh()};$('date').onchange=()=>{if($('date').value){s.date=$('date').value;$('siteDate').value=s.date;updateSiteReport();refresh()}};$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'일시정지':'재생'};let last=0;function tick(now){if(playing&&now-last>100){s.time=(s.time+.035)%24;refresh();last=now}requestAnimationFrame(tick)}requestAnimationFrame(tick);
async function readFile(f,keepCrop=false){if(!f)return;if(f.size>20e6)return toast('20 MB 이하 파일을 선택하세요.');const mime=f.type||(/\.pdf$/i.test(f.name)?'application/pdf':/\.png$/i.test(f.name)?'image/png':/\.jpe?g$/i.test(f.name)?'image/jpeg':'');if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(mime))return toast('PNG, JPG, WebP 또는 PDF를 선택하세요.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(f)});source={data,mime};pdfSource=mime==='application/pdf'?source:null;pdfPages=1;$('page').value=1;await analyzeInput(source,keepCrop&&s.plan?s.plan.crop:[0,0,1,1],f.name)}
$('file').onchange=async e=>{const f=e.target.files[0];e.target.value='';clearInterval(watchTimer);watchTimer=null;$('watchFile').textContent='원본 도면 변경 감지 켜기';await readFile(f)};
$('watchFile').onclick=async()=>{if(watchTimer){clearInterval(watchTimer);watchTimer=null;$('watchFile').textContent='원본 도면 변경 감지 켜기';return status('watchStatus','파일 변경 감지를 껐습니다.')}if(!window.showOpenFilePicker)return toast('이 브라우저는 파일 변경 감지를 지원하지 않습니다. 새 파일 업로드는 즉시 반영됩니다.');try{const [handle]=await showOpenFilePicker({types:[{description:'평면도',accept:{'image/png':['.png'],'image/jpeg':['.jpg','.jpeg'],'image/webp':['.webp'],'application/pdf':['.pdf']}}],multiple:false});let f=await handle.getFile(),last=f.lastModified,busy=false;await readFile(f);$('watchFile').textContent='원본 도면 변경 감지 끄기';status('watchStatus',f.name+' · 창이 보이는 동안 약 3초마다 저장 변경을 확인합니다.');watchTimer=setInterval(async()=>{if(document.hidden||busy)return;busy=true;try{const next=await handle.getFile();if(next.lastModified!==last){last=next.lastModified;await readFile(next,true)}}catch(e){clearInterval(watchTimer);watchTimer=null;status('watchStatus','원본 파일을 읽지 못했습니다. 다시 선택하세요.')}finally{busy=false}},3000)}catch(e){if(e.name!=='AbortError')toast('원본 파일을 열지 못했습니다.')}};
$('page').onchange=()=>{if(pdfSource)analyzeInput({...pdfSource,page:clamp(+$('page').value,1,+$('page').max)},[0,0,1,1],s.plan?.name)};$('reanalyze').onclick=()=>{if(source)analyzeInput(source,s.plan?.crop,s.plan?.name)};['threshold','minimum','thickness'].forEach(k=>$(k).oninput=queueAnalyze);document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>editor.setTool(b.dataset.tool));$('window').onclick=()=>editor.convert('window');$('solid').onclick=()=>editor.convert('wall');$('delete').onclick=()=>editor.remove();$('undo').onclick=()=>editor.undo();$('sample').onclick=()=>{++analyzeToken;clearTimeout(analyzeTimer);s.plan=null;source=null;pdfSource=null;$('editorSection').hidden=true;$('pageLabel').hidden=true;build();view('3d','model');status('fileStatus','샘플 공간으로 전환했습니다.')};
$('search').onclick=()=>searchLocation();$('address').onkeydown=e=>{if(e.key==='Enter')searchLocation()};$('roadSearch').onclick=postcode;$('closePostcode').onclick=()=>$('postcodeDialog').close();$('loadSite').onclick=loadSite;$('geolocate').onclick=()=>{if(!navigator.geolocation)return toast('현재 위치를 지원하지 않는 브라우저입니다.');status('searchStatus','현재 위치 권한을 확인하고 있습니다.');navigator.geolocation.getCurrentPosition(p=>{selectLocation(p.coords.latitude,p.coords.longitude,{source:'현재 위치'});status('searchStatus',`현재 위치 사용 · 기기 정확도 약 ${Math.round(p.coords.accuracy)} m. 지도에서 확인하세요.`)},e=>status('searchStatus','현재 위치를 가져오지 못했습니다. 주소 또는 좌표를 입력하세요.'),{timeout:15000,enableHighAccuracy:true})};$('building').onchange=selectBuilding;$('buildingHeight').onchange=()=>{const id=$('building').value,n=+$('buildingHeight').value;if(id&&Number.isFinite(n)){s.heights[id]=clamp(n,2,250);rebuildSite();updateSiteReport();status('heightSource','사용자 보정 높이')}};$('target').onclick=()=>{const b=s.site?.buildings.find(b=>b.id===$('building').value);if(!b)return toast('주변 건물을 먼저 선택하세요.');s.targetId=b.id;parcelMap.showSite();const ps=b.points.slice(0,-1);s.offsetX=ps.reduce((n,p)=>n+p[0],0)/ps.length;s.offsetZ=ps.reduce((n,p)=>n+p[1],0)/ps.length;$('offsetX').value=s.offsetX.toFixed(1);$('offsetZ').value=s.offsetZ.toFixed(1);rebuildSite();populateBuildings();updateSiteReport();view('3d','model');toast('선택 건물은 숨기고 내 모델을 그 자리에 놓았습니다. 축척·회전·위치를 맞추세요.')};$('clearTarget').onclick=()=>{s.targetId='';parcelMap.showSite();rebuildSite();populateBuildings();updateSiteReport()};
$('lights').onclick=()=>{s.lights=!s.lights;refresh()};$('clearLights').onclick=()=>{if(s.plan){editor.snapshot();s.plan.lamps=[];editor.draw();build()}};$('inspect').onclick=()=>{inspect=!inspect;$('inspect').classList.toggle('chosen',inspect);$('viewport').classList.toggle('inspect',inspect);toast(inspect?'바닥을 터치해 광선 차폐를 확인하세요.':'차폐 확인 모드를 종료했습니다.')};$('save').onclick=()=>{try{localStorage.setItem(STORAGE,JSON.stringify(project()));toast('도면·모델·위치·주변 데이터를 이 브라우저에 저장했습니다.')}catch{toast('브라우저 저장 공간이 부족합니다. JSON으로 내려받으세요.')}};$('exportJSON').onclick=()=>download(JSON.stringify(project(),null,2),'bitgyeol-project.json','application/json');$('importJSON').onchange=async e=>{const f=e.target.files[0];if(!f||f.size>15e6)return toast('15 MB 이하 프로젝트를 선택하세요.');try{const value=validProject(JSON.parse(await f.text()));siteToken++;Object.assign(s,value);setupInputs();parcelMap.panToPoint(s.lat,s.lon,true);parcelMap.showSite();$('loadSite').disabled=false;$('retrySite').hidden=!s.parcelSelection?.confirmed;updateSiteReport();status('analysisStatus',s.site?'저장된 대지 분석 결과입니다.':'건물 위치나 필지를 선택하면 분석을 시작합니다.');if(s.plan)setPlan(s.plan);else{$('editorSection').hidden=true;build()}rebuildSite();populateBuildings();stage(1);view('3d','model');toast('프로젝트를 불러왔습니다.')}catch(e){toast(e.message)}};$('exportOBJ').onclick=exportOBJ;$('capture').onclick=()=>{render();renderer.domElement.toBlob(b=>{if(b)download(b,'bitgyeol-light-study.png','image/png')})};
window.bitgyeol={getState:()=>s,getMode:()=>mode,getSun:solar,probeAt:p=>probeAt(new T.Vector3(...p)),shadowEnabled:()=>lampObjects.every(l=>l.light.castShadow),modelSignature:()=>s.plan?.walls.map(w=>[w.x1,w.y1,w.x2,w.y2,w.kind]).join('|'),setStep:stage};


