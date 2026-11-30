import {MapKit as L,connectKakao,searchKakao,kakaoReady,setMapType,setDistrict} from './kakao-adapter.js';
import {SiteMapLayers} from './site-map-layers.js';

export class ParcelMap {
  constructor(host,settings,onConfirm,onLocation,api,toast,onDraft){
    this.settings=settings;
    this.onConfirm=onConfirm;
    this.onLocation=onLocation;
    this.onDraft=onDraft;
    this.api=api;
    this.toast=toast;
    this.features=[];
    this.selected=new Set;
    this.layers=new Map;
    this.drawing=false;
    this.points=[];
    this.merged=null;

    host.innerHTML=`
      <div id="parcelMap" aria-label="대지 필지 선택 지도"></div>

      <div class="parcel-floating-bar glass-panel">
        <div class="parcel-actions">
          <button id="fetchParcels" title="현재 화면의 VWorld 연속지적도 조회">공식 필지</button>
          <button id="drawParcel" title="지도 위를 클릭해 임시 대지 경계 그리기">경계 그리기</button>
          <button id="finishParcel" class="btn-accent" hidden>그리기 완료</button>
          <button id="cancelParcel" hidden>취소</button>
          <button id="clearParcels">선택 해제</button>
          <span class="bar-divider" aria-hidden="true"></span>
          <button id="toggleMonoMap" class="chosen" title="건축 모노크롬 / 컬러 지도 전환">모노크롬</button>
        </div>
      </div>

      <div class="map-right-stack">
        <div class="map-settings-dock glass-panel">
          <div class="dock-status-row">
            <span class="status-dot"></span>
            <span id="boundaryKind">공식 필지 데이터 연결 필요</span>
          </div>
          <details class="map-connect-drawer">
            <summary>지도 · 지적 API 연결</summary>
            <div class="drawer-body thin-scroll">
              <details class="parcel-options" open>
                <summary>지적 데이터 (VWorld · GeoJSON)</summary>
                <p>실제 연속지적도는 VWorld 인증키가 필요합니다. 키는 로컬 서버 메모리에만 보관합니다.</p>
                <div class="inline">
                  <label>VWorld 인증키<input id="parcelKey" type="password" autocomplete="off"></label>
                  <label>등록 도메인<input id="parcelDomain" value="http://127.0.0.1:18767"></label>
                </div>
                <button id="connectParcels" class="wide">VWorld 연결</button>
                <a href="https://www.vworld.kr/" target="_blank" rel="noopener">VWorld 인증키 발급 ↗</a>
                <label>필지 GeoJSON 가져오기 (WGS84)<input id="parcelFile" type="file" accept=".json,.geojson,application/json"></label>
              </details>

              <section class="kakao-connection">
                <details id="kakaoSettings">
                  <summary>카카오맵 연결 (선택)</summary>
                  <p>카카오 개발자 앱의 <strong>JavaScript 키</strong>를 입력하세요.</p>
                  <label>JavaScript 키<input id="kakaoJSKey" type="password" autocomplete="off"></label>
                  <button id="connectKakaoButton" class="wide">카카오맵 연결</button>
                  <p>등록 도메인: <code>http://127.0.0.1:18767</code>, <code>http://localhost:18767</code></p>
                  <a href="https://apis.map.kakao.com/web/guide/" target="_blank" rel="noopener">앱 키 발급 안내 ↗</a>
                </details>
                <p id="kakaoStatus" role="status">기본 지도는 OpenStreetMap을 사용합니다.</p>
                <div class="kakao-types">
                  <button id="kakaoRoad">일반지도</button>
                  <button id="kakaoSky">위성지도</button>
                  <label><input type="checkbox" id="kakaoDistrict"> 지적편집도</label>
                </div>
              </section>
            </div>
          </details>
        </div>

        <section class="site-map-tools glass-panel" hidden>
          <div class="site-map-heading">
            <div>
              <h3 id="siteMapName">대지 주변 지도</h3>
              <p id="siteMapCoverage"></p>
            </div>
          </div>
          <div class="site-map-options">
            <label><input id="mapContext" type="checkbox" checked><span class="map-key map-key-context"></span>건물·도로</label>
            <label><input id="mapContours" type="checkbox" checked><span class="map-key map-key-terrain"></span>등고선 5m</label>
          </div>
          <div class="site-map-buttons">
            <button id="frameSite">선택지 중심</button>
            <button id="openTerrain" class="primary">지도 + 3D 보기</button>
          </div>
        </section>
      </div>

      <div class="parcel-bottom-dock glass-panel">
        <p id="parcelStatus" class="parcel-status" role="status">지도를 클릭해 위치를 고르거나, 경계를 직접 그려 대지를 선택하세요.</p>
        <div id="selectedParcels"></div>
        <div class="parcel-bottom">
          <div class="parcel-metric">
            <span class="metric-label">선택 대지</span>
            <strong id="parcelArea">선택한 필지 없음</strong>
          </div>
          <div class="parcel-cta-group">
            <button id="mergeParcels">하나로 묶기</button>
            <button id="confirmParcels" class="primary cta-dark">선택 필지로 대지 확정</button>
          </div>
        </div>
      </div>
    `;

    this.map=L.map('parcelMap').setView([settings.lat,settings.lon],18);
    this.siteLayers=new SiteMapLayers(this.map);

    const tools=host.querySelector('.site-map-tools');
    tools.querySelector('#frameSite').onclick=()=>{if(this.settings.site)this.siteLayers.frame(this.settings.site)};
    tools.querySelector('#mapContext').onchange=()=>this.showSite();
    tools.querySelector('#mapContours').onchange=()=>this.showSite();

    this.marker=L.circleMarker([settings.lat,settings.lon],{
      radius:7,interactive:false,color:'#141517',weight:2.5,fillColor:'#2563EB',fillOpacity:1
    }).addTo(this.map);

    const monoBtn=host.querySelector('#toggleMonoMap');
    monoBtn.onclick=()=>{
      const on=document.body.classList.toggle('mono-map');
      monoBtn.classList.toggle('chosen',on);
      monoBtn.textContent=on?'모노크롬':'컬러 지도';
    };

    const report=t=>document.getElementById('kakaoStatus').textContent=t;
    const connect=async key=>{
      try{
        await connectKakao(key);
        document.getElementById('kakaoSettings').open=false;
        report('카카오맵 연결됨 · 주소·장소 검색 및 전국 지도 이동 가능');
        setDistrict(document.getElementById('kakaoDistrict').checked);
      }catch(e){
        document.getElementById('kakaoSettings').open=true;
        report(e.message);
      }
    };
    document.getElementById('connectKakaoButton').onclick=async()=>{
      const input=document.getElementById('kakaoJSKey'),key=input.value.trim();
      if(!key)return report('JavaScript 키를 입력하세요.');
      const button=document.getElementById('connectKakaoButton');
      button.disabled=true;
      try{
        await api('/api/kakao-config',{key});
        input.value='';
        report('카카오맵에 연결하고 있습니다…');
        await connect(key);
      }catch(e){
        report(e.message);
      }finally{
        button.disabled=false;
      }
    };
    document.getElementById('kakaoRoad').onclick=()=>setMapType('road');
    document.getElementById('kakaoSky').onclick=()=>setMapType('sky');
    document.getElementById('kakaoDistrict').onchange=e=>setDistrict(e.target.checked);
    api('/api/kakao-config').then(d=>{if(d.configured)connect(d.javascriptKey)}).catch(()=>report('카카오맵 설정을 읽지 못했습니다. 빛결 실행.cmd로 실행하세요.'));

    this.map.on('click',e=>{
      if(!e.latlng)return;
      if(!this.drawing){
        this.onLocation(e.latlng.lat,e.latlng.lng,{pan:false,source:'지도 선택'});
        return;
      }
      this.points.push([e.latlng.lng,e.latlng.lat]);
      this.preview?.remove();
      this.preview=L.polyline(this.points.map(p=>[p[1],p[0]]),{color:'#2563EB',weight:2.5,dashArray:'6 4'}).addTo(this.map);
    });

    document.getElementById('fetchParcels').onclick=()=>this.fetch();
    document.getElementById('clearParcels').onclick=()=>{this.selected.clear();this.merged=null;this.repaint();this.onDraft()};
    document.getElementById('mergeParcels').onclick=()=>this.merge();
    document.getElementById('confirmParcels').onclick=()=>this.confirm();
    document.getElementById('drawParcel').onclick=()=>{
      this.drawing=true;
      this.points=[];
      this.map.getContainer().style.cursor='crosshair';
      document.getElementById('finishParcel').hidden=false;
      document.getElementById('cancelParcel').hidden=false;
      this.status('지도에서 대지 모서리를 3곳 이상 클릭한 뒤 [그리기 완료]를 누르세요.');
    };
    document.getElementById('cancelParcel').onclick=()=>this.cancelDraw();
    document.getElementById('finishParcel').onclick=()=>this.finishDraw();
    document.getElementById('connectParcels').onclick=async()=>{
      const input=document.getElementById('parcelKey');
      try{
        const d=await api('/api/parcel-config',{key:input.value,domain:document.getElementById('parcelDomain').value});
        input.value='';
        this.status(d.configured?'VWorld 키 연결 완료. [공식 필지] 버튼을 누르세요.':'인증키가 비어 있습니다.');
      }catch(e){this.status(e.message)}
    };
    document.getElementById('parcelFile').onchange=async e=>{
      const f=e.target.files[0];
      if(!f)return;
      if(f.size>8e6)return this.status('8 MB 이하 GeoJSON을 사용하세요.');
      try{
        this.load(JSON.parse(await f.text()),'imported');
        this.onDraft();
        this.status('GeoJSON 경계를 불러왔습니다. 필지를 클릭해 선택하세요.');
      }catch(e){this.status('GeoJSON을 읽지 못했습니다: '+e.message)}
    };

    if(settings.parcelSelection?.features?.length){
      this.load({type:'FeatureCollection',features:settings.parcelSelection.features},'restored');
      this.features.forEach(f=>this.selected.add(f.id));
      this.repaint();
    } else {
      this.repaint();
    }
  }

  status(text){document.getElementById('parcelStatus').textContent=text}
  search(query){return kakaoReady()?searchKakao(query):this.api('/api/search?q='+encodeURIComponent(query))}

  panToPoint(lat,lon,pan){
    this.marker.setLatLng([lat,lon]);
    if(pan)this.map.setView([lat,lon],18);
    this.selected.clear();
    this.merged=null;
    this.repaint();
  }

  showSite(frame=false){
    const site=this.settings.site, controls=document.querySelector('.site-map-tools');
    controls.hidden=!site;
    const terrain=document.getElementById('mapContours');
    terrain.disabled=!site?.terrain;
    this.siteLayers.draw(site,{terrain:terrain.checked,context:document.getElementById('mapContext').checked,targetId:this.settings.targetId});
    if(!site)return;
    document.getElementById('siteMapName').textContent=this.settings.address || '선택 위치 주변';
    document.getElementById('siteMapCoverage').textContent='반경 '+site.radius+' m · '+(site.terrain?'지형 90m':'지형 없음');
    if(frame)this.siteLayers.frame(site);
  }

  resize(){setTimeout(()=>this.map.invalidateSize(),40)}

  load(collection,source){
    if(collection.type!=='FeatureCollection'||!Array.isArray(collection.features))throw Error('FeatureCollection 형식이 필요합니다.');
    if(collection.features.length>1000)throw Error('필지를 1,000개 이하로 나눠주세요.');
    const features=collection.features.filter(f=>['Polygon','MultiPolygon'].includes(f.geometry?.type)).map((f,i)=>{
      const polys=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
      for(const poly of polys)for(const ring of poly){
        if(ring.length<4)throw Error('닫힌 경계가 필요합니다.');
        for(const p of ring)if(p.length<2||!p.slice(0,2).every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>85)throw Error('WGS84 경위도 좌표만 지원합니다.');
        if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error('폴리곤의 첫 점과 끝 점이 같아야 합니다.');
      }
      return{type:'Feature',id:String(f.properties?.pnu||f.properties?.PNU||f.id||'parcel-'+i),geometry:f.geometry,properties:{...f.properties,_source:source==='restored'?f.properties?._source||'imported':source}};
    });
    if(!features.length)throw Error('Polygon 또는 MultiPolygon 경계가 없습니다.');
    this.features=features;
    this.selected.clear();
    this.merged=null;
    this.redraw();
    const bounds=this.group.getBounds();
    if(bounds.isValid())this.map.fitBounds(bounds.pad(.1));
    document.getElementById('boundaryKind').textContent=source==='official'?'VWorld 연속지적도':source==='restored'?'저장한 대지 경계':'가져온 GeoJSON 경계';
  }

  redraw(){
    this.group?.remove();
    this.layers.clear();
    this.group=L.geoJSON({type:'FeatureCollection',features:this.features},{
      style:()=>({color:'#64748B',weight:1.25,fillColor:'#FFFFFF',fillOpacity:.22}),
      onEachFeature:(f,l)=>{
        this.layers.set(f.id,l);
        const label=document.createElement('span');
        label.textContent=f.properties?.jibun||f.properties?.addr||f.properties?.name||f.id;
        l.bindTooltip(label);
        l.on('click',e=>{
          if(this.drawing)return;
          L.DomEvent.stopPropagation(e);
          if(this.selected.has(f.id))this.selected.delete(f.id);
          else this.selected.add(f.id);
          this.merged=null;
          this.repaint();
          this.onDraft();
        });
      }
    }).addTo(this.map);
    this.repaint();
  }

  repaint(){
    for(const[id,layer]of this.layers){
      const f=this.features.find(f=>f.id===id), sel=this.selected.has(id), manual=f.properties._source==='manual';
      layer.setStyle({
        color:sel?'#2563EB':manual?'#EA580C':'#64748B',
        weight:sel?2.5:manual?1.75:1.25,
        fillColor:sel?'#2563EB':manual?'#FB923C':'#FFFFFF',
        fillOpacity:sel?.2:manual?.12:.22
      });
    }
    this.unionLayer?.remove();
    if(this.merged){
      this.unionLayer=L.geoJSON({type:'Feature',properties:{},geometry:{type:'MultiPolygon',coordinates:this.merged}},{
        interactive:false,style:{color:'#1D4ED8',weight:3.5,fillColor:'#2563EB',fillOpacity:.1}
      }).addTo(this.map);
    }
    const list=document.getElementById('selectedParcels');
    list.replaceChildren();
    const selected=this.features.filter(f=>this.selected.has(f.id));
    for(const f of selected){
      const b=document.createElement('button');
      b.className='parcel-chip';
      b.textContent=(f.properties.jibun||f.properties.addr||f.properties.name||f.id)+' ×';
      b.onclick=()=>{this.selected.delete(f.id);this.merged=null;this.repaint();this.onDraft()};
      list.append(b);
    }
    const area=this.merged?areaOf(this.merged):selected.reduce((sum,f)=>sum+areaOf(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates),0);
    const pyeong=area*0.3025;
    document.getElementById('parcelArea').textContent=selected.length
      ? `${selected.length}필지 · ${area.toLocaleString('ko-KR',{maximumFractionDigits:1})} m² (${pyeong.toLocaleString('ko-KR',{maximumFractionDigits:1})}평)${this.merged?' · 합필':''}`
      : '선택한 필지 없음';
    document.getElementById('mergeParcels').disabled=!selected.length;
    document.getElementById('confirmParcels').disabled=!selected.length;
  }

  merge(){
    const selected=this.features.filter(f=>this.selected.has(f.id));
    if(!selected.length)return null;
    try{
      this.merged=window.polygonClipping.union(...selected.map(f=>f.geometry.coordinates));
      this.repaint();
      this.status('선택 경계를 하나의 설계 대지로 묶었습니다.');
      return this.merged;
    }catch(e){
      this.status('경계를 합치지 못했습니다. 겹침이나 교차를 확인하세요.');
      return null;
    }
  }

  confirm(){
    const merged=this.merge();
    if(!merged)return;
    const features=this.features.filter(f=>this.selected.has(f.id));
    const layer=L.geoJSON({type:'MultiPolygon',coordinates:merged});
    const center=layer.getBounds().getCenter();
    this.onConfirm({
      features,
      geometry:{type:'MultiPolygon',coordinates:merged},
      area:areaOf(merged),
      center:{lat:center.lat,lon:center.lng},
      kind:features.every(f=>f.properties._source==='official')?'official':'unverified',
      confirmed:true
    });
  }

  cancelDraw(){
    this.drawing=false;
    this.points=[];
    this.preview?.remove();
    this.map.getContainer().style.cursor='';
    document.getElementById('finishParcel').hidden=true;
    document.getElementById('cancelParcel').hidden=true;
  }

  finishDraw(){
    if(this.points.length<3)return this.status('모서리를 3곳 이상 지정하세요.');
    const ring=[...this.points,this.points[0]];
    if(areaOf([[ring]])<1)return this.status('면적이 0인 경계는 사용할 수 없습니다. 넓게 지정하세요.');
    try{window.polygonClipping.union([ring])}catch{return this.status('서로 교차하지 않게 경계를 그려주세요.')}
    const id='manual-'+Date.now();
    this.features.push({type:'Feature',id,properties:{name:'임시 대지 경계',_source:'manual'},geometry:{type:'Polygon',coordinates:[ring]}});
    this.cancelDraw();
    this.selected.add(id);
    this.merged=null;
    this.redraw();
    this.onDraft();
    document.getElementById('boundaryKind').textContent='임시 경계 (직접 지정)';
    this.status('임시 대지 경계가 생성되었습니다. [선택 필지로 대지 확정]을 누르세요.');
  }

  async fetch(){
    const bounds=this.map.getBounds(),button=document.getElementById('fetchParcels');
    if(this.map.getZoom()<17)return this.status('필지를 불러오려면 지도를 더 확대하세요 (줌 17 이상).');
    button.disabled=true;
    try{
      this.status('공식 연속지적도를 조회하고 있습니다…');
      const d=await this.api(`/api/parcels?west=${bounds.getWest()}&south=${bounds.getSouth()}&east=${bounds.getEast()}&north=${bounds.getNorth()}`);
      if(d.needsKey)return this.status(d.error);
      this.load(d.collection,'official');
      this.onDraft();
      this.status(d.truncated?'최대 100개만 표시했습니다. 더 확대해서 조회하세요.':'공식 연속지적도를 불러왔습니다. 필지를 클릭해 선택하세요.');
    }catch(e){this.status(e.message)}
    finally{button.disabled=false}
  }
}

export function areaOf(multi){
  let area=0;
  for(const poly of multi)for(let j=0;j<poly.length;j++){
    const ring=poly[j],lat=ring.reduce((a,p)=>a+p[1],0)/ring.length,kx=111320*Math.cos(lat*Math.PI/180),ky=111320,origin=ring[0];
    let a=0;
    for(let i=1;i<ring.length;i++){
      const p=ring[i-1],q=ring[i];
      a+=(p[0]-origin[0])*kx*(q[1]-origin[1])*ky-(q[0]-origin[0])*kx*(p[1]-origin[1])*ky;
    }
    area+=(j?-1:1)*Math.abs(a)/2;
  }
  return Math.max(0,area);
}
