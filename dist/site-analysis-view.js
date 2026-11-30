import {summarizeSite} from './site-analysis.js';

const mapLabels = new Map(Object.entries({
  yes:'이름 없는 건물', roof:'지붕 구조물', apartments:'공동주택', residential:'주거 건물',
  commercial:'상업 건물', retail:'상점', office:'업무 건물', pedestrian:'보행자 도로',
  service:'진입로', footway:'보행로', path:'소로', residential_road:'주거지 도로',
  primary:'주요 도로', secondary:'보조 간선도로', tertiary:'지역 연결도로'
}));
const mapName = (name, road=false) => mapLabels.get(road && name==='residential' ? 'residential_road' : name) || name;
const distance = value => value.toLocaleString('ko-KR') + ' m';
const states = {night: '태양이 지평선 아래', unknown: '건물 차폐 판정 보류',
  blocked: '건물에 가려질 수 있음', open: '조회 범위에서 가리는 건물 없음'};

export function showSiteAnalysis(host, site, settings, solar) {
  const study = summarizeSite(site, settings.parcelSelection,
    [9, 12, 15].map(hour => ({hour, ...solar(hour)})), settings.heights, settings.targetId);
  const fact = (label, value) => {
    const row = document.createElement('div'), term = document.createElement('dt'), detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    row.append(term, detail);
    return row;
  };
  const facts = document.createElement('dl');
  facts.className = 'site-facts';
  facts.append(
    fact('조회 좌표', site.lat.toFixed(6) + ', ' + site.lon.toFixed(6)),
    fact('대지 경계', study.boundary + (study.area === null ? '' : ' · 약 ' + study.area.toLocaleString('ko-KR') + ' m²')),
    fact('주변 건물', study.mapAvailable ? study.count + '개 · 높이 추정 ' + study.estimated + '개' : '자료 조회 실패'),
    fact('가까운 도로 중심선', study.road ? mapName(study.road.name, true) + ' · ' + distance(study.road.metres) + ' ' + study.road.direction : '확인 자료 없음'),
    fact('기준점 지형 고도', study.altitude === null ? '자료 조회 실패' : '약 ' + distance(study.altitude) + ' · 주변 고도 차 ' + distance(study.relief))
  );

  const heading = text => {
    const node = document.createElement('h3');
    node.textContent = text;
    return node;
  };
  const list = items => {
    const node = document.createElement('ul');
    for (const text of items) {
      const item = document.createElement('li');
      item.textContent = text;
      node.append(item);
    }
    return node;
  };
  host.replaceChildren(facts);
  if (study.nearest.length) host.append(heading('가까운 건물'), list(study.nearest.map(b =>
    b.direction + '쪽 ' + distance(b.metres) + ' · ' + mapName(b.name) + ' · 높이 ' + distance(b.height) + ' (' + b.source + ')')));
  host.append(heading(settings.date + ' · 직사광 차폐 예비 검토 (한국 시간)'),
    list(study.sun.map(sample => String(sample.hour).padStart(2, '0') + ':00 · ' +
      sample.direction + ' · 태양 고도 ' + sample.altitude + '° · ' + states[sample.state] +
      (sample.building ? ' (' + mapName(sample.building) + ')' : ''))));
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = '반경 ' + site.radius + ' m, 기준점 지면에서 1.5 m 높이의 건물 차폐만 추정합니다. ' +
    (study.containingBuildings ? '기준점을 포함하거나 대상 건물로 지정된 형상 ' + study.containingBuildings + '개는 제외했습니다. ' : '') +
    '실내 조도·법정 일조는 별도 검토가 필요합니다. ' +
    [site.mapSource, site.terrain?.source].filter(Boolean).join(' / ');
  host.append(note);
  if (site.warnings.length) host.append(list(site.warnings));
}


