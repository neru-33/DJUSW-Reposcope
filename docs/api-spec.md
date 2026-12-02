# API 명세

이 문서는 RepoScope 웹 화면과 Spring API 사이의 HTTP 계약을 정한다. 기능 번호는 [기능 명세](feature-spec.md), 화면 번호는 [화면 흐름](screen-flow.md), 테이블은 [데이터 모델](data-model.md)을 따른다. 확장 기능 R-11~R-13의 API는 구현할 때 추가한다.

## 1. 공통 규칙

- 경로는 `/api`와 `/auth`로 시작한다. 배포 환경의 기본 경로는 프록시에서 처리한다.
- 요청과 응답은 JSON이고, 필드 이름은 `snake_case`다.
- 시각은 UTC ISO 8601로 주고받는다. 예: `2026-11-07T01:23:45Z`
- 날짜는 `YYYY-MM-DD`로 주고받는다.
- 인증은 세션 쿠키를 쓴다. 쿠키는 `HttpOnly`다.
- `POST`, `PATCH`, `DELETE` 요청은 `X-CSRF-Token` 헤더를 보낸다. 값은 `GET /api/me`의 `csrf_token`이다. 운영자 로그인 요청은 제외한다.

### 목록 응답

목록 API는 `page`와 `size`를 받는다. `page`는 1부터 시작하고, `size`의 기본값과 최댓값은 50이다.

```json
{
  "items": [],
  "page": 1,
  "size": 50,
  "total": 0
}
```

### 오류 응답

```json
{
  "error": "invalid_request",
  "message": "프로젝트 이름은 1~100자로 입력하세요."
}
```

입력값 오류에는 필드별 내용을 담을 수 있다.

```json
{
  "error": "invalid_request",
  "message": "입력값을 확인하세요.",
  "fields": { "name": "1~100자로 입력하세요." }
}
```

| 상태 | `error` | 뜻 |
|---|---|---|
| 400 | `invalid_request` | 입력값이 잘못됨 |
| 400 | `consent_required` | 개인정보 동의가 없음 |
| 401 | `unauthorized` | 로그인 필요 |
| 401 | `invalid_credentials` | ID, 비밀번호, OTP가 틀림 |
| 401 | `temp_password_expired` | 임시 비밀번호가 만료됨 |
| 403 | `forbidden` | 권한 없음 |
| 403 | `profile_required` | 가입을 끝내지 않음 |
| 403 | `csrf` | CSRF 토큰이 없거나 틀림 |
| 404 | `not_found` | 대상 없음 |
| 405, 415 | `invalid_request` | 지원하지 않는 메서드 또는 미디어 타입 |
| 409 | `duplicate_student_id` | 이미 쓰는 학번 |
| 409 | `duplicate_operator_username` | 소문자로 변환한 운영자 ID가 이미 사용 중 |
| 409 | `self_operator_change` | 자기 계정 비활성화 또는 직위 변경 요청 |
| 409 | `last_super_admin` | 마지막 활성 `SUPER_ADMIN` 비활성화 또는 직위 변경 요청 |
| 409 | `project_archived` | 보관한 프로젝트라 수정할 수 없음 |
| 409 | `already_member` | 이미 참여 중 |
| 409 | `invalid_invite` | 초대 코드가 없거나 만료됨 |
| 409 | `last_leader` | 마지막 팀장을 바꾸거나 제외할 수 없음 |
| 409 | `repo_already_linked` | 저장소가 이미 프로젝트에 연결됨 |
| 423 | `locked` | 운영자 계정이 잠시 잠김 |
| 429 | `too_many_attempts` | 로그인 시도 횟수 초과 |
| 500 | `internal_error` | 서버 오류 |

권한 칸의 `조회 권한`은 팀원, `PROFESSOR`, `SUPER_ADMIN`, `ADMIN`이다. `공개 조회 권한`은 조회 권한에 더해, 공개 범위가 `STUDENTS`인 프로젝트의 다른 팀 학생이다. 권한 없이 다른 팀의 프로젝트를 요청하면 `403 forbidden`으로 응답한다.

## 2. 상태 확인

| 메서드 | 경로 | 권한 | 응답 |
|---|---|---|---|
| GET | `/api/health` | 없음 | `200 {"status":"ok"}` |
| GET | `/api/version` | 없음 | `200 {"version":"v0.1.0"}` (`APP_VERSION` 값, 미설정 시 `unknown`) |

## 3. 학생 인증 (R-1)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/auth/github/login?next=/projects` | 없음 | GitHub 로그인 시작. `next`는 같은 사이트 상대 경로만 허용 |
| GET | `/auth/github/callback` | 없음 | 로그인 완료 후 `next`로 이동 |
| POST | `/auth/logout` | 로그인 | 세션 종료, `204` |
| GET | `/api/me` | 로그인 | 현재 사용자 |
| POST | `/api/me/profile` | 로그인 | 가입 정보 저장, `204` |

### `GET /api/me`

```json
{
  "user": {
    "id": 7,
    "github_id": 1234567,
    "login": "student-a",
    "role": "STUDENT",
    "name": "홍길동"
  },
  "auth": "github",
  "csrf_token": "토큰",
  "consent_required": false,
  "profile_required": false
}
```

`github_id`와 `name`은 `null`일 수 있다. `auth`는 `github` 또는 `operator`다.

### `POST /api/me/profile`

```json
{
  "name": "홍길동",
  "student_id": "20261234",
  "department": "컴퓨터공학과",
  "consent": true
}
```

`student_id`는 필수이며 숫자 8자리 문자열이다. `department`는 선택이다. 실패하면 `400 invalid_request`, `400 consent_required`, `409 duplicate_student_id`로 응답한다.

## 4. 운영자 인증 (R-2)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | `/auth/admin/login` | 없음 | ID와 비밀번호 확인 |
| GET | `/auth/admin/state` | 설정 단계 세션 | 현재 단계 조회 |
| POST | `/auth/admin/password` | `PASSWORD_CHANGE`, `ACTIVE` | ID와 비밀번호 변경 |
| GET | `/auth/admin/otp/setup` | `OTP_SETUP` | OTP 등록 정보 발급 |
| POST | `/auth/admin/otp/setup` | `OTP_SETUP` | OTP 등록 완료 |
| POST | `/auth/admin/otp` | `OTP` | OTP 확인 |

```json
{ "username": "admin01", "password": "비밀번호" }
```

`/auth/admin/login`은 다음 단계를 돌려준다. ID가 없거나 비밀번호가 틀려도 같은 `401 invalid_credentials`로 응답한다.
같은 IP의 실패 기록이 최근 15분 동안 20회에 도달하면 그 이후의 로그인과 OTP 확인 시도는 `429 too_many_attempts`로 거부한다. 20번째 실패 자체는 인증 실패로 응답하고, 21번째 시도부터 차단한다.
`must_change_password`가 참인 계정의 임시 비밀번호는 `temp_password_expires_at`부터 사용할 수 없으며 `401 temp_password_expired`로 응답한다. 임시 비밀번호 발급 시 이 값은 발급 시각으로부터 72시간 뒤로 정한다. 계정 자체의 `expires_at`은 별도 사용 기한이며, 이 기한이 지난 계정은 `401 invalid_credentials`로 응답한다.
`GET /auth/admin/state`도 같은 형식으로 현재 단계와 해당 세션의 CSRF 토큰을 돌려준다.

```json
{ "stage": "OTP", "csrf_token": "토큰" }
```

| 요청 | 본문 |
|---|---|
| `POST /auth/admin/password` | `{ "current_password": "", "new_password": "", "new_username": "" }` |
| `POST /auth/admin/otp/setup`, `POST /auth/admin/otp` | `{ "code": "123456" }` |

`new_username`은 최초 발급된 임시 비밀번호를 변경할 때 필수다. 재발급된 임시 비밀번호를 변경할 때는 선택이며, 생략하거나 공백만 보내면 현재 ID를 유지한다. 새 ID는 최대 255자까지 받으며, 앞뒤 공백을 제거하고 소문자로 변환한 값이 현재 ID와 다르고 다른 운영자가 사용 중이지 않아야 한다. `GET /auth/admin/otp/setup`은 `{ "secret": "", "otpauth_uri": "" }`를 돌려준다.
`POST /auth/admin/password`는 변경 후 `{ "stage": "", "csrf_token": "" }`을 돌려주며, 현재 세션 외의 운영자 세션을 종료한다.
`POST /auth/admin/otp/setup`과 `POST /auth/admin/otp`는 확인에 성공하면 `{ "stage": "ACTIVE", "csrf_token": "" }`을 돌려준다.

## 5. 프로젝트 (R-3, R-5)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects` | 학생, 교수, 운영자 | 목록 |
| GET | `/api/projects/public` | `STUDENT` | 공개 프로젝트 목록 |
| POST | `/api/projects` | `STUDENT` | 등록, `201` |
| GET | `/api/projects/{id}` | 공개 조회 권한 | 상세 |
| GET | `/api/projects/{id}/readme` | 공개 조회 권한 | 대표 저장소 README |
| PATCH | `/api/projects/{id}` | 팀장, 운영자 | 수정 |
| POST | `/api/projects/{id}/archive` | 팀장, 운영자 | 보관, `204` |
| POST | `/api/projects/{id}/status` | 팀장, 운영자 | 진행 상태 변경, `204` |
| GET | `/api/projects/{id}/status-history` | 공개 조회 권한 | 상태 이력 |

학생은 자기 프로젝트만 받고, 교수와 운영자는 전체 프로젝트를 받는다. 교수는 조회만 할 수 있다.

`GET /api/projects`의 조회 조건은 `q`, `status`, `include_archived`, `page`, `size`다.

```json
{
  "items": [
    {
      "id": 12,
      "name": "RepoScope",
      "team_name": "이클립스",
      "description": "캡스톤 프로젝트 운영 서비스",
      "status": "DEVELOPMENT",
      "visibility": "STUDENTS",
      "my_role": "LEADER",
      "leader_name": "홍길동",
      "member_count": 4,
      "last_activity_at": "2026-11-07T01:23:45Z",
      "weekly_activity": [0, 2, 5, 8, 6, 0, 11, 14, 17, 21, 18, 24, 19, 26, 31, 22],
      "archived": false
    }
  ],
  "page": 1,
  "size": 50,
  "total": 1
}
```

교수나 운영자가 조회하면 `my_role`은 `null`이다. `weekly_activity`는 이번 주를 포함한 최근 16주의 주간 활동 수(커밋, PR, 이슈, 리뷰 합계)이고 마지막 값이 이번 주다.

### `GET /api/projects/public`

공개 범위가 `STUDENTS`이고 보관하지 않은 프로젝트를 돌려준다. 조회 조건은 `q`, `status`, `sort`, `page`, `size`다. `q`는 이름, 팀 이름, 설명에서 찾는다. `sort` 값은 `recent_activity`(기본), `name`, `created`다.

응답 항목은 `GET /api/projects`와 같고, `my_role` 대신 요청한 학생이 팀원인지 나타내는 `is_member`를 준다.

### `POST /api/projects`

```json
{
  "name": "RepoScope",
  "team_name": "이클립스",
  "description": "캡스톤 프로젝트 운영 서비스",
  "starts_on": "2026-10-12",
  "ends_on": "2026-11-30",
  "visibility": "TEAM"
}
```

`team_name`, `description`, `starts_on`, `ends_on`, `visibility`는 선택이다. `visibility` 값은 `TEAM`(기본), `STUDENTS`다. 등록한 학생은 팀장이 되고, 응답은 상세 응답과 같다. `PATCH`는 같은 필드 중 바꿀 값만 받는다. 선택 필드를 `null`로 보내면 해당 값을 지우고, 생략하면 기존 값을 유지한다. `name`과 `visibility`는 `null`로 바꿀 수 없다. 수정 응답은 상세 응답과 같다.

### `GET /api/projects/{id}`

```json
{
  "id": 12,
  "name": "RepoScope",
  "team_name": "이클립스",
  "description": "캡스톤 프로젝트 운영 서비스",
  "starts_on": "2026-10-12",
  "ends_on": "2026-11-30",
  "status": "DEVELOPMENT",
  "visibility": "STUDENTS",
  "my_role": "LEADER",
  "archived": false,
  "can_edit": true,
  "created_at": "2026-10-20T01:00:00Z",
  "members": [
    { "user_id": 7, "name": "홍길동", "login": "student-a", "github_id": 1234567, "role": "LEADER" }
  ],
  "repos": [
    { "repo_id": 987654, "full_name": "team/project-web", "is_private": false, "is_primary": true, "collect_status": "COLLECTING" }
  ]
}
```

- `members`는 팀장을 먼저, 나머지는 이름순으로 준다. 학번은 넣지 않는다. 화면은 `github_id`로 프로필 사진 주소를 만든다.
- `repos`는 연결 중인 저장소다. `collect_status`는 과거 기록 작업이 `PENDING`이면 `BACKFILLING`, GitHub에서 App이나 저장소 선택을 제거하여 `repos.status`가 `UNLINKED`이면 `UNLINKED`, 그 밖에는 `COLLECTING`이다.
- 팀원이 아닌 학생이 공개 프로젝트를 조회하면 `my_role`은 `null`, `can_edit`은 `false`다.

### `GET /api/projects/{id}/readme`

대표 저장소의 README를 Markdown으로 준다. worker가 저장한 `repo_readmes`를 읽고, API는 GitHub를 호출하지 않는다.

```json
{
  "available": true,
  "repo_full_name": "team/project-web",
  "is_private": false,
  "path": "README.md",
  "html_url": "https://github.com/team/project-web#readme",
  "markdown": "# RepoScope\n..."
}
```

표시할 수 없으면 `available`이 `false`이고 `reason`을 준다.

| `reason` | 경우 |
|---|---|
| `NO_PRIMARY_REPO` | 대표 저장소가 없음 |
| `NOT_FOUND` | README가 없거나 아직 가져오지 않음 |

- 공개 조회 권한이 있으면 대표 저장소가 비공개 저장소여도 README를 준다.
- 화면은 Markdown을 HTML로 바꿀 때 허용 목록 방식으로 정리한다. 이미지와 링크 주소는 기능 명세 R-3의 규칙대로 바꾸고, 상대 경로의 기준은 `path`가 있는 폴더다.

### `POST /api/projects/{id}/status`

```json
{ "status": "VERIFICATION", "memo": "기능 구현 완료" }
```

`status` 값은 `PLANNING`, `DEVELOPMENT`, `VERIFICATION`, `DONE`이다. `memo`는 선택이고 500자까지다. 앞뒤 공백은 지우고, 비어 있으면 저장하지 않는다. 이전 단계로도 바꿀 수 있다. 지금과 같은 상태를 보내면 `400 invalid_request`다. 보관한 프로젝트는 `409 project_archived`다.

### `GET /api/projects/{id}/status-history`

최신 변경이 먼저 오고, 공통 목록 규칙에 따라 `page`, `size`를 받는다. 프로젝트를 등록할 때의 항목은 `from_status`가 `null`이다.

```json
{
  "items": [
    {
      "id": 31,
      "from_status": "DEVELOPMENT",
      "to_status": "VERIFICATION",
      "changed_by_name": "홍길동",
      "memo": "기능 구현 완료",
      "changed_at": "2026-11-07T01:23:45Z"
    }
  ],
  "page": 1,
  "size": 50,
  "total": 1
}
```

## 6. 팀원 (R-4)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects/{id}/members` | 조회 권한 | 목록 |
| PATCH | `/api/projects/{id}/members/{user_id}` | 팀장, 운영자 | 역할 변경 |
| DELETE | `/api/projects/{id}/members/{user_id}` | 팀장, 운영자 | 제외, `204` |
| POST | `/api/projects/{id}/invites` | 팀장, 운영자 | 초대 코드 발급, `201` |
| POST | `/api/invites/accept` | `STUDENT` | 초대 코드로 참여 |

```json
{
  "items": [
    {
      "user_id": 7,
      "name": "홍길동",
      "student_id": "20261234",
      "login": "student-a",
      "role": "LEADER",
      "joined_at": "2026-10-20T01:00:00Z"
    }
  ]
}
```

역할 변경 본문은 `{ "role": "LEADER" }`이고, 값은 `LEADER` 또는 `MEMBER`다.
역할 변경 응답은 `{ "user_id": 7, "role": "LEADER" }`다. 팀원 목록은 공통 목록 규칙에 따라 `page`, `size`, `total`을 함께 반환하며 제외된 팀원은 포함하지 않는다.

초대 코드 발급 응답의 `code`는 이 응답에서만 볼 수 있다. 코드는 대소문자를 구분하는 22자이며 영문자, 숫자, `-`, `_`로 구성된다. 참여 요청의 앞뒤 공백은 무시한다. 팀원을 제외하면 기존 초대 코드는 무효가 되며, 다시 초대하려면 코드를 새로 발급해야 한다.

```json
{ "code": "aB3dEf5gHi7jKl9mNo_PqQ", "expires_at": "2026-11-14T01:00:00Z" }
```

참여 요청은 `{ "code": "aB3dEf5gHi7jKl9mNo_PqQ" }`이고, 응답은 `{ "project_id": 12 }`다.

## 7. 결과물 (R-6)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects/{id}/deliverables` | 조회 권한 | 목록 |
| POST | `/api/projects/{id}/deliverables` | 팀원, 운영자 | 등록, `201` |
| PATCH | `/api/projects/{id}/deliverables/{deliverable_id}` | 등록자, 팀장, 운영자 | 수정 |
| DELETE | `/api/projects/{id}/deliverables/{deliverable_id}` | 등록자, 팀장, 운영자 | 삭제, `204` |

```json
{
  "kind": "SLIDES",
  "title": "최종 발표자료",
  "url": "https://example.com/slides"
}
```

`kind` 값은 `DOCUMENT`, `SLIDES`, `DEMO_VIDEO`, `REPOSITORY`, `OTHER`다. 응답에는 `id`, `created_by_name`, `created_at`, `can_edit`을 추가한다. `can_edit`은 보관하지 않은 프로젝트에서 등록자, 팀장 또는 운영자에게 `true`이며 수정과 삭제 버튼 표시에 사용한다.

목록은 공통 목록 응답 형식으로 `page`, `size`, `total`을 포함한다. 제외된 등록자는 결과물을 수정하거나 삭제할 수 없다. 수정 요청은 `kind`, `title`, `url` 중 변경할 항목만 보낼 수 있다. 등록자는 로그인한 사용자로 기록하며 요청에서 지정할 수 없다. 보관한 프로젝트의 결과물은 변경할 수 없다.

## 8. 저장소 (R-7)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects/{id}/repos` | 조회 권한 | 연결된 저장소 |
| GET | `/api/projects/{id}/repo-candidates` | 팀장, 운영자 | 연결 가능한 저장소 |
| POST | `/api/projects/{id}/repos` | 팀장, 운영자 | 연결, `201` |
| POST | `/api/projects/{id}/repos/{repo_id}/primary` | 팀장, 운영자 | 대표 저장소로 지정, `204` |
| DELETE | `/api/projects/{id}/repos/{repo_id}` | 팀장, 운영자 | 연결 해제, `204` |

```json
{
  "items": [
    {
      "repo_id": 987654,
      "full_name": "team/project",
      "is_private": true,
      "is_primary": true,
      "collect_status": "COLLECTING",
      "last_activity_at": "2026-11-07T01:23:45Z",
      "linked_at": "2026-10-21T01:00:00Z"
    }
  ]
}
```

| `collect_status` 값 | 화면 표시 |
|---|---|
| `BACKFILLING` | 과거 기록 가져오는 중 |
| `COLLECTING` | 수집 중 |
| `UNLINKED` | 연결 해제됨 |

`collect_status`는 과거 기록 작업이 `PENDING`이면 `BACKFILLING`, GitHub에서 App이나 저장소 선택을 제거하여 `repos.status`가 `UNLINKED`이면 `UNLINKED`, 그 밖에는 `COLLECTING`이다.

`repo-candidates`는 로그인한 사용자의 접근 가능 저장소 중 프로젝트에 연결되지 않은 수집 대상을 돌려준다. 수집 대상은 `repos.status`가 `LINKED`이고 설치 상태가 `ACTIVE`인 저장소다. `install_url`은 `GITHUB_APP_INSTALL_URL` 환경 변수로 설정한다.

```json
{
  "install_url": "https://github.com/apps/reposcope-djusw/installations/new",
  "items": [
    { "repo_id": 987654, "full_name": "team/project", "is_private": true }
  ]
}
```

접근 가능 저장소 목록은 로그인할 때 갱신한다. GitHub App을 설치한 뒤에는 화면이 `/auth/github/login?next=` 주소로 이동해 목록을 새로 받는다.

연결 요청은 `{ "repo_id": 987654 }`다. 이미 연결된 저장소인지 먼저 확인하여 `409 repo_already_linked`로 응답한다. 그다음 연결 후보인지 확인하고, 후보에 없으면 `403 forbidden`으로 응답한다. 여러 요청이 같은 저장소를 동시에 연결하면 한 요청만 성공한다. 이미 연결된 저장소에 대한 나머지 요청은 `409 repo_already_linked`로 응답한다.

처음 연결한 저장소는 대표 저장소가 된다. 대표 지정 요청은 본문 없이 보낸다. 대표 저장소의 연결을 해제하면 남은 저장소 중 가장 먼저 연결한 저장소가 대표가 된다. 해제 시각은 `unlinked_at`에 기록하고, 이후 활동은 프로젝트 목록의 `last_activity_at` 집계에서 제외한다. 보관한 프로젝트의 저장소 연결·대표 지정·해제는 `409 project_archived`로 응답한다.

## 9. 활동 (R-8)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects/{id}/activities` | 공개 조회 권한 | 활동 목록 |

조회 조건은 `from`, `to`, `kind`, `actor`, `repo_id`, `page`, `size`다. `from`과 `to`는 날짜이고 한국 시간 기준으로 해석한다. `kind` 값은 `COMMIT`, `PR`, `ISSUE`, `REVIEW`다.

```json
{
  "items": [
    {
      "id": 501,
      "kind": "PR",
      "ref": "42",
      "parent_ref": null,
      "title": "저장소 목록 화면 추가",
      "state": "merged",
      "actor_login": "student-a",
      "actor_name": "홍길동",
      "repo_full_name": "team/project",
      "occurred_at": "2026-11-06T01:23:45Z",
      "merged_at": "2026-11-06T05:00:00Z",
      "url": "https://github.com/team/project/pull/42"
    }
  ],
  "page": 1,
  "size": 50,
  "total": 1
}
```

프로젝트 팀원과 연결되지 않은 작성자는 `actor_name`이 `null`이고, 화면에 `미연결 작성자`로 표시한다.

## 10. 통계 (R-9)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/projects/{id}/stats` | 공개 조회 권한 | 프로젝트 통계 |

조회 조건은 `from`, `to`다. 값이 없으면 프로젝트 전체 기간을 집계한다.

```json
{
  "summary": {
    "commits": 120,
    "pull_requests": 34,
    "issues": 21,
    "reviews": 40,
    "open_pull_requests": 3,
    "merged_pull_requests": 29,
    "last_activity_at": "2026-11-07T01:23:45Z"
  },
  "weekly": [
    {
      "week_start": "2026-11-02",
      "commits": 18,
      "pull_requests": 5,
      "merged_pull_requests": 4,
      "issues": 3,
      "reviews": 7
    }
  ],
  "members": [
    {
      "user_id": 7,
      "name": "홍길동",
      "login": "student-a",
      "pull_requests": 10,
      "reviews": 12,
      "issues": 6,
      "commits": 40
    }
  ],
  "unlinked_actors": {
    "pull_requests": 0,
    "reviews": 0,
    "issues": 0,
    "commits": 3
  }
}
```

`week_start`는 한국 시간 월요일이다. 활동이 없는 주도 0으로 포함한다. `from`이 없으면 가장 이른 활동이 있는 주부터, `to`가 없거나 이번 주보다 뒤면 이번 주까지 담고, 활동이 없어 시작 주를 정할 수 없으면 빈 배열이다.

`open_pull_requests`는 기간 안에 생성된 PR 중 지금 열려 있는 PR 수다. 병합 PR 수는 `merged_at` 기준이라 기간을 준 활동 목록과 다를 수 있다.

`members`는 현재 팀원 전부와 기간 안에 활동이 있는 제외된 팀원을 이름순으로 담는다. 커밋, PR, 이슈, 리뷰 수는 `members` 합계와 `unlinked_actors`를 더하면 `summary`와 같다.

## 11. 사용자 관리 (R-10)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/admin/users` | `SUPER_ADMIN`, `ADMIN` | 목록 |
| PATCH | `/api/admin/users/{id}` | `SUPER_ADMIN`, `ADMIN` | 학번, 이름 수정 |
| POST | `/api/admin/users/{id}/disable` | `SUPER_ADMIN`, `ADMIN` | 비활성화, `204` |
| POST | `/api/admin/users/{id}/enable` | `SUPER_ADMIN`, `ADMIN` | 비활성화 해제, `204` |

목록의 조회 조건은 `page`, `size`다. 이름, 학번, GitHub 로그인 이름으로 찾는 `q`는 확장 기능이다.

```json
{
  "items": [
    {
      "id": 7,
      "name": "홍길동",
      "student_id": "20261234",
      "department": "컴퓨터공학과",
      "login": "student-a",
      "role": "STUDENT",
      "disabled": false,
      "registered_at": "2026-10-20T01:00:00Z"
    }
  ],
  "page": 1,
  "size": 50,
  "total": 1
}
```

`PATCH` 본문은 `name`, `student_id` 중 바꿀 값만 받는다. `department` 수정은 확장 기능이다.

## 12. 운영자 계정 (R-2)

초기 완성에서는 화면 없이 이 API로 운영자 계정을 관리한다. 사용 방법은 운영 문서에 적는다.

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/admin/operators` | `SUPER_ADMIN` | 목록 |
| POST | `/api/admin/operators` | `SUPER_ADMIN` | 계정 발급, `201` |
| PATCH | `/api/admin/operators/{id}` | `SUPER_ADMIN` | 직위, 이름, 비활성화 변경, `200` |
| POST | `/api/admin/operators/{id}/reset-password` | `SUPER_ADMIN` | 임시 비밀번호 재발급, `200` |
| POST | `/api/admin/operators/{id}/reset-otp` | `SUPER_ADMIN` | OTP 초기화, `204` |

목록은 공통 `page`, `size` 규칙을 따르며 `id` 오름차순으로 정렬한다. 경로의 `{id}`는 목록에 표시되는 숫자 계정 ID다.

```json
{
  "items": [
    {
      "id": 21,
      "username": "admin02",
      "name": "담당자",
      "role": "ADMIN",
      "stage": "PASSWORD_CHANGE",
      "status": "ENABLED"
    }
  ],
  "page": 1,
  "size": 50,
  "total": 1
}
```

- `stage`는 비밀번호 변경이 필요하면 `PASSWORD_CHANGE`, OTP 등록이 필요하면 `OTP_SETUP`, 설정을 마쳤으면 `ACTIVE`다.
- `status`는 비활성화 상태면 `DISABLED`, 계정 기한 또는 변경 전 임시 비밀번호 기한이 지났으면 `EXPIRED`, 그 외에는 `ENABLED`다. 비활성화 상태를 우선 표시한다.

발급 요청은 `username`, `name`, `role` 세 필드를 받는다. `role`은 `ADMIN` 또는 `PROFESSOR`다. ID는 앞뒤 공백을 제거한 뒤 소문자로 저장하고 최대 255자까지 받는다. 이름은 앞뒤 공백을 제거한 뒤 1~100자로 받는다.

```json
{ "username": "admin02", "name": "담당자", "role": "ADMIN" }
```

발급과 재발급 응답은 다음과 같다. 재발급 요청은 본문 없이 보내며 현재 `username`을 돌려준다. 임시 비밀번호는 두 응답에서만 볼 수 있고, 각각 발급한 시각부터 72시간 동안 사용할 수 있다. 두 응답에 `Cache-Control: no-store`를 넣는다.

```json
{
  "id": 21,
  "username": "admin02",
  "temp_password": "임시 비밀번호",
  "temp_password_expires_at": "2026-11-10T01:00:00Z"
}
```

수정 요청은 다음 필드 중 변경할 값만 받는다. 적어도 한 필드를 보내야 하며, 응답은 수정된 목록 항목 한 건이다.

```json
{ "role": "PROFESSOR", "name": "담당 교원", "disabled": true }
```

- `role`은 `SUPER_ADMIN`, `ADMIN`, `PROFESSOR` 중 하나다. 직위가 바뀌면 기존 세션이 종료된다.
- `name`은 앞뒤 공백을 제거한 뒤 1~100자로 받는다.
- `disabled: true`는 계정을 비활성화하고 기존 세션을 종료한다. `disabled: false`는 운영자 계정의 비활성화를 해제한다. 비활성화된 계정의 로그인은 `401 invalid_credentials`로 응답한다.

임시 비밀번호를 재발급하면 기존 세션이 종료되고 다음 로그인은 현재 ID로 `PASSWORD_CHANGE`부터 시작한다. 비밀번호 변경 단계에서 새 ID를 선택할 수 있으며, OTP 등록 정보는 유지한다. OTP 초기화는 비밀키, 등록 시각, 재사용 방지 값을 지우고 기존 세션을 종료한다. 비밀번호 변경이 필요한 계정은 비밀번호 변경 후 OTP를 등록한다.

성공한 발급, 수정, 비밀번호 재발급, OTP 초기화의 작업자 ID, 대상 계정 ID, 작업 시각을 감사 로그에 기록한다.

| 상태 | `error` | 뜻 |
|---|---|---|
| 400 | `invalid_request` | 목록 조건, 경로 ID 또는 요청 본문이 잘못됨 |
| 401 | `unauthorized` | 로그인 필요 |
| 403 | `forbidden` | `SUPER_ADMIN` 권한 필요 |
| 403 | `profile_required` | 가입 미완료 |
| 403 | `csrf` | CSRF 토큰이 없거나 틀림 |
| 404 | `not_found` | 대상 운영자 계정 없음 |
| 409 | `duplicate_operator_username` | 소문자로 변환한 ID가 이미 사용 중 |
| 409 | `self_operator_change` | 자기 계정 비활성화 또는 직위 변경 요청 |
| 409 | `last_super_admin` | 마지막 `ENABLED` 상태의 `SUPER_ADMIN` 비활성화 또는 직위 변경 요청 |

두 보호 조건이 모두 적용되면 `last_super_admin`을 반환한다.
