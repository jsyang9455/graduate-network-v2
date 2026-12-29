#!/usr/bin/env python3
"""Write remaining handover HTML documents."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def page(title, cover_sub, body):
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>{title}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <section class="cover">
    <div class="brand">JJOBB</div>
    <h1>{title}</h1>
    <p class="sub">{cover_sub}</p>
    <p class="meta">전북지역 졸업생 취업지원플랫폼<br>
    사이트: https://jjobb.kr<br>
    작성일: 2026년 12월 29일<br>
    근거: 고도화 과업지시서 9.2 결과물 제출, Ⅵ. 납품 및 인수인계</p>
  </section>
  {body}
</body>
</html>
"""


docs = {}

docs["02-데이터베이스-스키마-ERD.html"] = page(
    "데이터베이스 스키마 및 ERD",
    "스키마, 초기 데이터, 테이블 관계",
    """
<h2>1. 제출 파일</h2>
<table>
  <tr><th>파일</th><th>내용</th></tr>
  <tr><td>schema.sql</td><td>기본 테이블 생성문</td></tr>
  <tr><td>migrations/</td><td>기본 스키마 이후 추가·변경 SQL. 번호 순서로 적용합니다.</td></tr>
  <tr><td>이 PDF</td><td>테이블 목록, 관계, 초기 데이터 설명</td></tr>
</table>
<div class="warn">database/seed.sql은 개발용 샘플입니다. 샘플 계정 비밀번호가 들어 있어 이 납품 폴더에 넣지 않았고, 운영 데이터베이스에 넣으면 안 됩니다.</div>

<h2>2. 적용 순서</h2>
<ol>
  <li>schema.sql로 기본 테이블을 만듭니다.</li>
  <li>migrations 폴더의 SQL을 파일 이름 순서로 적용합니다. 서버가 켜질 때도 아직 적용되지 않은 파일을 적용합니다.</li>
  <li>역할, 메뉴, 권한 초기값은 마이그레이션 010에 들어 있습니다.</li>
</ol>

<h2>3. 초기 데이터</h2>
<table>
  <tr><th>데이터</th><th>어디서 만들어지나</th></tr>
  <tr><td>역할 6종</td><td>시스템 관리자, 학교 관리자, 교사, 학생, 졸업생, 기업. 마이그레이션 010</td></tr>
  <tr><td>메뉴</td><td>학교·권한, 회원, 이력서, 상담, 채용, 지원, 추천, 견학, 커뮤니티, 메시지, 통계. 마이그레이션 010</td></tr>
  <tr><td>역할별 메뉴 권한</td><td>마이그레이션 010의 role_menu_permissions</td></tr>
  <tr><td>학교·학과</td><td>시스템 관리자가 코드 관리 화면에서 등록합니다. 샘플 학교를 운영 데이터로 쓰지 않습니다.</td></tr>
  <tr><td>메인 현황</td><td>site_stats 테이블은 서버가 없으면 만들고 기본 항목을 넣습니다. 화면 기본값은 실제 회원·합격 집계입니다.</td></tr>
</table>

<h2>4. 테이블 목록</h2>
<p>현재 스키마와 마이그레이션에서 만드는 테이블은 아래와 같습니다. site_stats는 서버 기동 시 생성됩니다.</p>
<table>
  <tr><th>영역</th><th>테이블</th></tr>
  <tr><td>학교·권한</td><td>schools, departments, roles, menus, role_menu_permissions, user_roles, school_transfers, audit_logs</td></tr>
  <tr><td>회원</td><td>users, graduate_profiles, company_profiles, majors</td></tr>
  <tr><td>채용</td><td>jobs, job_applications, job_scraps, job_keywords, company_visit_cards</td></tr>
  <tr><td>이력서</td><td>resumes, resume_items, resume_versions, resume_documents, resume_keywords, files</td></tr>
  <tr><td>상담</td><td>counseling_sessions, counseling_journals, counseling_journal_photos, counseling_documents, counseling_ledger_entries, counseling_form_sections, counseling_form_items</td></tr>
  <tr><td>추천</td><td>job_recommendations, recommendation_feedback</td></tr>
  <tr><td>견학·공지·교육</td><td>field_trips, field_trip_applications, field_trip_reports, announcements, education_programs, education_program_applications, certificates</td></tr>
  <tr><td>소통</td><td>posts, comments, post_categories, post_scraps, post_reports, connections, mentorships, messages, notifications</td></tr>
  <tr><td>현황</td><td>site_stats</td></tr>
</table>

<h2>5. ERD 관계</h2>
<p>업무 테이블은 학교 단위로 나뉩니다. 핵심 관계는 아래와 같습니다.</p>
<table>
  <tr><th>관계</th><th>설명</th></tr>
  <tr><td>schools 1 — 다 users</td><td>회원은 한 학교에 속합니다. 기업 회원은 학교가 없을 수 있습니다.</td></tr>
  <tr><td>schools 1 — 다 departments</td><td>학과는 학교마다 따로 관리합니다.</td></tr>
  <tr><td>users 다 — 다 roles</td><td>user_roles로 역할을 붙입니다. 역할은 학교 범위와 함께 저장됩니다.</td></tr>
  <tr><td>roles 다 — 다 menus</td><td>role_menu_permissions가 메뉴별 읽기·쓰기 권한을 가집니다.</td></tr>
  <tr><td>users 1 — 1 graduate_profiles</td><td>졸업생 프로필</td></tr>
  <tr><td>users 1 — 1 company_profiles</td><td>기업 프로필과 승인 상태</td></tr>
  <tr><td>company_profiles 1 — 다 jobs</td><td>기업 공고. 학교를 비우면 로그인한 학교 사용자에게 공통으로 보입니다.</td></tr>
  <tr><td>jobs 1 — 다 job_applications</td><td>지원. 이력서는 resume_id로 연결됩니다.</td></tr>
  <tr><td>users 1 — 다 resumes</td><td>이력서. 항목은 resume_items, 이전 내용은 resume_versions</td></tr>
  <tr><td>users 1 — 다 counseling_sessions</td><td>상담 신청. 상담교사와 학생이 같은 학교여야 합니다.</td></tr>
  <tr><td>counseling_journals</td><td>상담일지. 사진 counseling_journal_photos, 문서 counseling_documents</td></tr>
  <tr><td>counseling_ledger_entries</td><td>상담대장 행. 학교와 연도 순번을 가집니다.</td></tr>
  <tr><td>company_visit_cards</td><td>기업체 방문조사카드. 승인 상태를 가집니다.</td></tr>
  <tr><td>field_trips 1 — 다 applications, reports</td><td>견학 일정, 신청, 사후 보고</td></tr>
  <tr><td>posts 1 — 다 comments, scraps, reports</td><td>커뮤니티 글</td></tr>
  <tr><td>files</td><td>이력서 PDF, 상담 문서, 첨부, 학교 로고의 파일 정보</td></tr>
  <tr><td>audit_logs</td><td>관리 작업 기록</td></tr>
</table>

<h2>6. 개인정보</h2>
<p>회원 이메일과 전화번호는 암호화해 저장합니다. 조회는 별도 검색값으로 합니다. 화면과 API는 권한에 따라 연락처를 가립니다. 스키마 파일에는 운영 개인정보가 들어 있지 않습니다.</p>

<h2>7. 백업</h2>
<p>운영 데이터베이스 백업본은 개인정보가 있으므로 이 폴더에 넣지 않습니다. 인수인계 때 별도 매체로 전달합니다.</p>
""",
)

docs["06-디자인-파일-목록.html"] = page(
    "디자인 파일 목록",
    "HTML, CSS, 이미지",
    """
<h2>1. 제출 범위</h2>
<p>과업지시서의 디자인 파일은 PSD, HTML입니다. 이 사업은 기존 HTML/CSS/JS 화면을 계승해 고도화했습니다. 그래서 디자인 원본은 HTML과 CSS입니다.</p>
<div class="warn">PSD 파일은 없습니다. 포토샵 원본을 새로 만들지 않았고, 화면은 HTML과 CSS로 구성되어 있습니다.</div>

<h2>2. 이 폴더에 복사한 파일</h2>
<table>
  <tr><th>위치</th><th>내용</th></tr>
  <tr><td>06-디자인/html/</td><td>화면 HTML</td></tr>
  <tr><td>06-디자인/css/</td><td>화면 스타일</td></tr>
  <tr><td>06-디자인/images/</td><td>로고, 배너, 로그인 이미지</td></tr>
</table>
<p>동작은 js/ 폴더의 JavaScript가 담당합니다. JavaScript는 소스 코드 제출에 포함됩니다.</p>

<h2>3. CSS</h2>
<table>
  <tr><th>파일</th><th>쓰임</th></tr>
  <tr><td>style.css</td><td>공통 색, 글꼴, 기본 배치</td></tr>
  <tr><td>theme.css</td><td>현재 화면 테마. 흰 헤더, 카드, 버튼</td></tr>
  <tr><td>dashboard.css</td><td>로그인 후 대시보드와 사이드 메뉴</td></tr>
  <tr><td>auth.css</td><td>로그인·회원가입</td></tr>
  <tr><td>jobs.css</td><td>채용 목록과 상세</td></tr>
  <tr><td>counseling.css</td><td>상담 화면</td></tr>
  <tr><td>form-sheet.css</td><td>상담일지, 취업상담카드, 상담대장, 방문조사카드 양식</td></tr>
  <tr><td>announcements.css</td><td>박람회·견학·청년취업지원 공지</td></tr>
  <tr><td>networking.css</td><td>JJOBB 밴드</td></tr>
  <tr><td>certificates.css</td><td>자격 관련 화면</td></tr>
</table>

<h2>4. 주요 화면 HTML</h2>
<table>
  <tr><th>구분</th><th>파일</th></tr>
  <tr><td>공개</td><td>index.html, login.html, register.html, help.html</td></tr>
  <tr><td>학생·졸업생</td><td>dashboard.html, jobs.html, career.html, counseling.html, networking.html, community.html, education-programs.html, job-fair.html, industry-visit.html, certification-support.html, profile.html</td></tr>
  <tr><td>교사</td><td>counseling-journal.html, counseling-card.html, counseling-ledger.html</td></tr>
  <tr><td>기업</td><td>job-create.html, job-edit.html, applicant-detail.html, company-profile.html, visit-card.html</td></tr>
  <tr><td>관리자</td><td>admin-users.html, admin-board.html, admin-codes.html, admin-announcements.html, admin-jobs.html, admin-permissions.html, admin-counseling-forms.html, consent-print.html</td></tr>
</table>

<h2>5. 화면 기준</h2>
<ul>
  <li>PC와 휴대전화에서 같이 보이도록 만들었습니다.</li>
  <li>권장 브라우저는 Chrome, Edge, Safari입니다.</li>
  <li>로고는 images/logo-jjobb.png 입니다.</li>
  <li>로그인한 뒤 메뉴는 회원 유형과 권한에 따라 달라집니다.</li>
</ul>
""",
)

docs["08-배포운영-가이드.html"] = page(
    "배포·운영 가이드",
    "서버 운영과 일상 점검",
    """
<h2>1. 운영 주소</h2>
<table>
  <tr><th>항목</th><th>내용</th></tr>
  <tr><td>사이트</td><td>https://jjobb.kr</td></tr>
  <tr><td>도움말</td><td>https://jjobb.kr/help.html</td></tr>
  <tr><td>상태 확인</td><td>https://jjobb.kr/api/health</td></tr>
  <tr><td>구성</td><td>Nginx, 화면 파일, Express API, PostgreSQL, Docker Compose</td></tr>
</table>
<p>브라우저는 같은 주소의 /api 로 서버에 요청합니다. 데이터베이스 포트는 외부에 열지 않습니다.</p>

<h2>2. 서버에서 확인할 것</h2>
<ul>
  <li>사이트가 열리는지</li>
  <li>/api/health 가 정상인지</li>
  <li>로그인이 되는지</li>
  <li>디스크 여유와 백업 파일이 생기는지</li>
</ul>
<p>자세한 설치 명령은 저장소의 docs/deploy-aws.md 와 scripts/aws-up.sh 에 있습니다. 이 문서에는 비밀키를 적지 않습니다.</p>

<h2>3. 비밀값</h2>
<ul>
  <li>데이터베이스 비밀번호, JWT 비밀키, 개인정보 암호화 키는 서버 .env 에만 둡니다.</li>
  <li>.env 는 저장소에 올리지 않습니다.</li>
  <li>키를 바꾸면 기존 로그인과 암호화된 연락처에 영향이 있으므로 운영 중에 임의로 바꾸지 않습니다.</li>
</ul>

<h2>4. 코드 반영</h2>
<ol>
  <li>저장소에서 최신 코드를 받습니다.</li>
  <li>화면 파일만 바뀐 경우에도 브라우저에서 강력 새로고침을 합니다.</li>
  <li>서버 코드나 데이터베이스 변경이 있으면 백엔드를 다시 시작합니다. 시작 시 아직 적용되지 않은 마이그레이션을 적용합니다.</li>
  <li>반영 후 로그인, 도움말, 주요 메뉴를 확인합니다.</li>
</ol>

<h2>5. 백업</h2>
<p>데이터베이스 백업은 서버의 backups 폴더에 쌓이도록 구성되어 있습니다. 백업 파일에는 개인정보가 있으므로 학교 밖으로 공개하지 않습니다. 복구는 백업 파일과 같은 암호화 키가 있어야 연락처를 읽을 수 있습니다.</p>

<h2>6. 운영 규칙</h2>
<table>
  <tr><th>항목</th><th>기준</th></tr>
  <tr><td>비밀번호</td><td>8자 이상</td></tr>
  <tr><td>자동 로그아웃</td><td>30분 미사용</td></tr>
  <tr><td>첨부</td><td>파일 하나 8MB까지</td></tr>
  <tr><td>알림</td><td>화면 안 알림. 문자·알림톡 실발송은 계정 미등록</td></tr>
  <tr><td>워크넷</td><td>인증키 미제공. 연동 상태는 미설정</td></tr>
  <tr><td>공개되면 안 되는 경로</td><td>backend, database, docs, scripts, backups, .env</td></tr>
</table>

<h2>7. 장애 때</h2>
<ul>
  <li>화면은 보이는데 로그인이 안 되면 API 상태(/api/health)를 확인합니다.</li>
  <li>다른 학교 자료가 보이면 즉시 사용을 중지하고 개발 담당에게 알립니다.</li>
  <li>디스크가 부족하면 오래된 백업을 학교 보관 위치로 옮긴 뒤 정리합니다.</li>
</ul>

<h2>8. 학교가 직접 하는 일</h2>
<ul>
  <li>회원, 기업 승인, 공지, 교육 프로그램 등록</li>
  <li>상담교사 지정</li>
  <li>학교 로고와 학과 관리</li>
</ul>
<p>콘텐츠 등록은 관리자 화면에서 학교가 직접 합니다.</p>
""",
)

for name, html in docs.items():
    (ROOT / name).write_text(html, encoding="utf-8")
    print("wrote", name)
