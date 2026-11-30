# 빛결(Bitgyeol) Render 무료 웹 배포 가이드

이 폴더(`작업중/고우혁/빛결_웹배포_v3/`)는 Render 무료 플랜에서 바로 실행되도록 구성된 Python 웹 서버 버전입니다.

## 포함된 변경 사항
- **v3 UX/UI 톤 적용**: 따뜻한 아이보리 캔버스(`#F7F6F3`), 빛결 오렌지 포인트(`#EA6A1F`), 햇빛 오브 로고, 매트 블랙 필 버튼
- **VWorld 지도 타일 서버 프록시 (`/api/vworld-tile/...`)**: 브라우저에 API 키를 노출하지 않고 서버에서 브이월드 기본 지도를 중계
- **VWorld 연속지적도 (`/api/parcels`)**: 서버 환경변수 `VWORLD_API_KEY` / `VWORLD_DOMAIN` 사용
- **클라우드 실행 설정**: `render.yaml`, `Procfile`, `PORT` 동적 바인딩(`0.0.0.0`), `/healthz` 헬스체크

## Render 배포 절차 (최초 1회)
1. 이 폴더를 GitHub 저장소(Public 또는 Private)에 업로드합니다. *(주의: API 키나 `.env` 파일은 절대 올리지 마세요.)*
2. [Render 대시보드](https://dashboard.render.com/) → **New +** → **Blueprint** 선택 → GitHub 저장소 연결 (`render.yaml` 자동 인식).
3. 환경변수 입력 화면에서 아래 2가지를 입력합니다:
   - `VWORLD_API_KEY`: 발급받은 VWorld 인증키
   - `VWORLD_DOMAIN`: 배포 완료 후 부여된 Render 주소 (예: `https://bitgyeol-studio.onrender.com`)
4. **VWorld 오픈API 관리 페이지**의 서비스 도메인 목록에 위 Render 주소(`https://bitgyeol-studio.onrender.com`)를 추가 등록하면 모든 팀원이 동일한 공개 URL에서 브이월드 지도와 연속지적도를 바로 사용할 수 있습니다.
