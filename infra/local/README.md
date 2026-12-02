# 로컬 실행 환경

내 컴퓨터에서 서비스를 실행하는 방법이다. AWS 계정과 자격 증명이 필요 없다.

| 구성 | 서비스 | 사용자 |
|---|---|---|
| 기본 | postgres, migrate, api | 모든 팀원 |
| 수집 | 기본 구성 + moto, moto-init, ingest, worker | 수집, 인프라 담당 |

moto는 S3, SQS, SSM Parameter Store를 흉내 내는 오픈소스 AWS 에뮬레이터다. ingest는 API Gateway와 수신 Lambda를 대신해 운영과 같은 핸들러를 실행한다([수신 Lambda 안내](../../webhook/README.md)). worker 안내는 [여기](../../backend/worker/README.md)에 있다. 화면은 해당 작업에서 이 compose 파일에 서비스로 추가한다.

## 필요한 것

- Docker Desktop (`docker compose` 명령이 동작해야 한다)
- Git

## 처음 실행

저장소 루트에서 실행한다.

1. `.env.example`을 `.env`로 복사한다.
2. `.env`에서 `DB_PASSWORD`에 로컬에서만 쓰는 임의 값을 입력한다. `DB_NAME`, `DB_USER`는 compose와 API에 기본값이 없으므로 `.env.example`의 값(`reposcope`)을 그대로 두거나 원하는 값으로 바꾼다. 비어 있으면 시작하지 않는다. 수집 구성을 쓰면 `LOCAL_NAME_PREFIX`(moto 자원 이름의 접두어)는 `.env.example`의 값을 그대로 두고, `LOCAL_WEBHOOK_SECRET`에 32자 이상의 임의 값을 입력한다. 수신 함수는 32자보다 짧은 비밀값을 설정되지 않은 것으로 보고 `503`으로 응답한다. `.env`는 커밋하지 않는다.
3. 수집 구성에서 GitHub App 연동까지 시험하려면 `.env`의 `GITHUB_APP_ID`와 `GITHUB_APP_PRIVATE_KEY_FILE`(내 컴퓨터에 있는 PEM 파일의 경로)을 입력한다. 키 파일은 worker의 `/run/secrets/github-app-key`에 읽기 전용으로 들어간다. 비워 두면 GitHub 연동만 꺼지고 정상 시작한다. 키 파일은 저장소에 올리지 않는다.
4. Docker Desktop을 실행해 둔다.

`.env`를 이전에 만든 팀원은 `DB_USER`가 비어 있으면 시작하지 않고, `LOCAL_NAME_PREFIX`가 없으면 수집 구성이 시작하지 않는다. `.env.example`의 새 항목을 `.env`에 옮긴다. `DB_NAME`, `DB_USER`를 바꿨다면 기존 DB 볼륨에는 이전 값이 남아 있으므로 `down -v`로 지우고 다시 시작한다.

기본 구성은 `migrate`가 수집·계정 DB 마이그레이션을 완료한 뒤 API를 시작한다. 기존 DB에도 아직 적용하지 않은 마이그레이션을 순서대로 적용한다.

기본 구성:

```bash
docker compose --env-file .env -f infra/local/compose.yml up -d --build
```

수집 구성:

```bash
docker compose --env-file .env -f infra/local/compose.yml --profile ingest up -d --build
```

## 확인

| 확인 | 명령 | 기대 결과 |
|---|---|---|
| API 상태 | `curl -i http://localhost:8080/api/health` | `200` |
| API 버전 | `curl -i http://localhost:8080/api/version` | `APP_VERSION` 값 |
| DB 준비 | `docker compose --env-file .env -f infra/local/compose.yml ps` | postgres가 `healthy` |
| moto 초기화(수집) | `docker compose --env-file .env -f infra/local/compose.yml --profile ingest logs moto-init` | `로컬 AWS 준비 완료` |
| 큐 목록(수집) | `docker compose --env-file .env -f infra/local/compose.yml --profile ingest run --rm --no-deps --entrypoint aws moto-init sqs list-queues` | `<접두어>-events`, `<접두어>-events-dlq` |
| 수신 함수 상태(수집) | `curl -i http://localhost:9000/health` | `200` |
| worker 시작(수집) | `docker compose --env-file .env -f infra/local/compose.yml --profile ingest logs worker` | `worker_started` |

## 수신에서 저장까지 시험

서명한 샘플 이벤트를 수신 함수(`ingest`)에 보내 S3, SQS, worker를 거쳐 `activities`까지 저장되는 흐름을 확인한다. 수집 구성을 시작한 상태에서 저장소 루트의 Git Bash로 실행한다. 샘플 이벤트는 `backend/worker/tests/fixtures/github/`에 있다.

수신 함수를 거치지 않고 SQS 메시지를 직접 넣는 시험은 [worker 안내](../../backend/worker/README.md)에 있다.

### 준비

아래 함수를 같은 Git Bash 창에서 한 번 정의한다. 서명 비밀값은 `.env`에서 읽어 환경 변수로만 넘기며 화면에 출력하지 않는다.

```bash
export MSYS_NO_PATHCONV=1
C="docker compose --env-file .env -f infra/local/compose.yml --profile ingest"
export WEBHOOK_SECRET="$(grep '^LOCAL_WEBHOOK_SECRET=' .env | cut -d= -f2-)"
P="$(grep '^LOCAL_NAME_PREFIX=' .env | cut -d= -f2-)"   # moto 자원 이름의 접두어

psql_() { $C exec -T postgres sh -c "psql -qAt -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"$1\""; }
aws_()  { $C run --rm --no-deps --entrypoint aws moto-init "$@"; }
send()  {  # fixture 이름, 이벤트, delivery ID, [--bad-signature]
  docker run --rm --network reposcope-local_default -e WEBHOOK_SECRET -v "$PWD:/src:ro" python:3.13-slim \
    python /src/webhook/tools/send_test_webhook.py http://ingest:8080/webhook \
    "/src/backend/worker/tests/fixtures/github/$1.json" --event "$2" --delivery "$3" $4
}
```

PC에 Python이 있으면 `WEBHOOK_SECRET=<값> python webhook/tools/send_test_webhook.py http://localhost:9000/webhook <payload.json> --event <이벤트> --delivery <ID>`로 바로 보내도 된다.

### 시험

worker가 큐를 읽는 데 몇 초 걸리므로 확인은 보낸 뒤 5~10초 기다렸다가 한다.

| 확인 | 보내는 것 | 기대 결과 |
|---|---|---|
| 저장 | `send installation.created installation d-install` 후 `send push push d-push` | 둘 다 `202`. `psql_ "SELECT event, status FROM processed_deliveries ORDER BY received_at"`에 두 건이 `PROCESSED`, `psql_ "SELECT kind, count(*) FROM activities GROUP BY kind"`가 `COMMIT\|2` |
| 중복 | 같은 delivery로 `send push push d-push`를 다시 보낸다 | `202`. `COMMIT` 개수가 그대로 `2`, worker 로그에 `"result": "DUPLICATE"` |
| 서명 오류 | `send push push d-bad --bad-signature` | `401`. `psql_ "SELECT count(*) FROM processed_deliveries WHERE delivery_id='d-bad'"`가 `0`이고 `aws_ s3 ls s3://$P-raw-events --recursive`에 `d-bad` 파일이 없다 |

- `push`는 먼저 `installation.created`로 저장소를 연결(LINKED)해야 저장된다. 연결되지 않은 저장소의 활동은 저장하지 않는다.
- 중복을 다시 보내면 수신 함수는 같은 S3 키에 덮어쓰고 메시지를 큐에 다시 넣는다. 중복은 worker가 `processed_deliveries`로 걸러낸다.
- 서명이 틀린 요청은 수신 함수가 `401`로 끝내므로 S3와 SQS에 아무것도 남지 않는다.
- 같은 이벤트를 처음부터 다시 시험하려면 `down -v`로 DB를 비우고 `up`을 다시 실행한다. moto는 재시작하면 S3와 큐도 비워진다.

## 접속 주소

| 대상 | 주소 | 비고 |
|---|---|---|
| API | `http://localhost:8080` | localhost에서만 접근 |
| PostgreSQL | `localhost:5432` | localhost에서만 접근 |
| 수신 함수 | `http://localhost:9000/webhook` | 수집 구성, localhost에서만 접근 |
| moto | `http://localhost:4566` | 수집 구성, localhost에서만 접근 |

## moto가 만드는 자원

`moto-init`이 시작할 때 아래 자원을 만든다. moto는 재시작하면 내용이 사라지므로 `up`을 다시 실행하면 다시 만든다. 이름의 접두어는 `.env`의 `LOCAL_NAME_PREFIX`(예시 값 `reposcope`)이고, `moto-init`, `ingest`, `worker`가 같은 값을 쓴다.

| 종류 | 이름 | 설정 |
|---|---|---|
| S3 | `<접두어>-raw-events` | 원본 이벤트 보관 |
| SQS | `<접두어>-events` | 가시성 타임아웃 60초, 롱 폴링 20초, 5회 수신 실패 시 DLQ |
| SQS | `<접두어>-events-dlq` | 실패 메시지 보관 |
| SSM | `/<접두어>/webhook-secret`, `/<접두어>/db-password`, `/<접두어>/github-app-key` | `github-app-key`는 `CHANGE_ME` |

AWS SDK를 쓰는 코드는 `AWS_ENDPOINT_URL` 환경 변수가 있으면 moto로 접속하므로 코드에 주소를 쓰지 않는다. compose 안의 컨테이너는 `http://moto:5000`, 내 컴퓨터에서 실행하는 프로그램은 `http://localhost:4566`을 쓴다.

## 종료와 초기화

| 하는 일 | 명령 |
|---|---|
| 종료 (DB 데이터 유지) | `docker compose --env-file .env -f infra/local/compose.yml --profile ingest down` |
| 종료 후 DB 데이터 삭제 | 위 명령에 `-v`를 붙인다 |
| 코드를 바꾼 뒤 API·수신 함수·worker 다시 빌드 | `up -d --build`를 다시 실행한다 |

## 운영과 다른 점

| 항목 | 로컬 | AWS |
|---|---|---|
| 자격 증명 | 고정 값 `test` (moto는 검사하지 않음) | 실행 역할 |
| 권한 | 검사 없음 | 역할별 최소 권한 |
| DB 접속 | SSL 없음 (`DB_SSLMODE=disable`) | RDS는 SSL을 사용 |
| SQS 전달 | 대체로 한 번씩, 순서대로 | 표준 큐는 같은 메시지가 중복되거나 순서가 바뀔 수 있음 |
| 저장 | moto는 메모리에만 저장 | 영구 저장 |
| 네트워크 | 모든 포트가 localhost에만 열림 | 보안 그룹으로 제한 |

로컬 시험을 통과해도 IAM 권한 누락이나 SSL 설정 문제는 AWS에서만 드러난다.

## 자주 겪는 문제

| 증상 | 원인과 해결 |
|---|---|
| `failed to connect to the docker API` | Docker Desktop이 실행 중이 아니다. 실행한 뒤 다시 시도한다. |
| `.env에 DB_PASSWORD를 설정한다` | `.env`를 만들지 않았거나 값이 비어 있다. 처음 실행 2번을 한다. |
| `port is already allocated` (5432, 8080, 4566, 9000) | 같은 포트를 쓰는 프로그램이 있다. 종료하거나 `.env`의 `DB_PORT`를 바꾼다(5432만 변경 가능). |
| API가 DB에 접속하지 못함 | postgres가 `healthy`가 될 때까지 기다린 뒤 `logs api`를 확인한다. |
| DB 비밀번호를 바꿨는데 반영되지 않음 | 기존 볼륨에 이전 비밀번호가 남아 있다. `down -v`로 지우고 다시 실행한다. |
