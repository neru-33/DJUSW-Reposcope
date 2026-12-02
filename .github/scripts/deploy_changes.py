"""deploy 워크플로가 이번에 백엔드와 화면 중 무엇을 배포할지 정한다.

구성요소마다 "마지막으로 배포에 성공한 커밋"과 지금 커밋을 비교한다. 직전 push와 비교하지 않는 이유는,
대기 중인 실행이 새 실행에 밀려 취소되거나 배포가 실패했을 때 그 변경이 빠지지 않게 하기 위해서다.
판단할 기록이 없거나 비교할 수 없으면 배포하는 쪽을 고른다.

결과는 GITHUB_OUTPUT에 backend=true|false, web=true|false로 쓴다.
"""

import json
import os
import subprocess
import sys

# 성공 여부를 볼 job 이름. deploy.yml의 name과 같아야 한다.
JOB_NAMES = {"backend": "EC2 배포(SSM)", "web": "화면 업로드와 캐시 무효화"}
# 두 구성요소를 모두 다시 배포하는 파일
SHARED = (".github/workflows/deploy.yml", ".github/scripts/deploy_changes.py")
BACKEND = ("backend/api/", "backend/worker/", "backend/migrations/", "infra/deploy/")
# worker 이미지는 저장소 루트를 빌드 컨텍스트로 쓴다.
BACKEND_FILES = (".dockerignore",)
WEB = ("frontend/",)
HISTORY = 30


def classify(paths):
    """바뀐 파일 목록에서 배포할 구성요소 집합을 돌려준다. Markdown 문서는 배포 대상이 아니다."""
    targets = set()
    for path in paths:
        if path.endswith(".md"):
            continue
        if path in SHARED:
            return {"backend", "web"}
        if path.startswith(BACKEND) or path in BACKEND_FILES:
            targets.add("backend")
        elif path.startswith(WEB):
            targets.add("web")
    return targets


def last_deployed(runs_with_jobs):
    """[(run, jobs)]에서 구성요소별로 가장 나중에 성공한 배포 job의 커밋을 돌려준다."""
    found = {}
    for run, jobs in runs_with_jobs:
        for job in jobs:
            if job["conclusion"] != "success":
                continue
            for component, name in JOB_NAMES.items():
                if job["name"] != name:
                    continue
                if component not in found or job["completed_at"] > found[component][0]:
                    found[component] = (job["completed_at"], run["head_sha"])
    return {component: sha for component, (_, sha) in found.items()}


def decide(bases, changed_since):
    """bases: 구성요소별 마지막 배포 커밋. changed_since(sha): 바뀐 파일 목록, 비교할 수 없으면 None."""
    result = {}
    for component in JOB_NAMES:
        base = bases.get(component)
        paths = changed_since(base) if base else None
        result[component] = paths is None or component in classify(paths)
    return result


def api(path):
    out = subprocess.run(["gh", "api", path], check=True, capture_output=True, encoding="utf-8")
    return json.loads(out.stdout)


def history(repo, current_run_id):
    runs = api(f"repos/{repo}/actions/workflows/deploy.yml/runs?branch=main&per_page={HISTORY}")
    for run in runs["workflow_runs"]:
        if str(run["id"]) != current_run_id:
            yield run, api(f"repos/{repo}/actions/runs/{run['id']}/jobs?per_page=50")["jobs"]


def changed_since(base):
    out = subprocess.run(
        ["git", "-c", "core.quotepath=false", "diff", "--name-only", "--no-renames", base, "HEAD"],
        capture_output=True,
        encoding="utf-8",
    )
    return out.stdout.splitlines() if out.returncode == 0 else None


def main():
    if os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch":
        # 수동 실행: 태그를 비우면 둘 다 배포한다. 태그를 지정하면 되돌리기이며 EC2 배포만 job 조건이 실행한다.
        rollback = bool(os.environ.get("INPUT_TAG"))
        result = {"backend": not rollback, "web": not rollback}
    else:
        bases = last_deployed(history(os.environ["GITHUB_REPOSITORY"], os.environ.get("GITHUB_RUN_ID", "")))
        for component in JOB_NAMES:
            print(f"{component}: 마지막 배포 커밋 {bases.get(component, '없음')}", file=sys.stderr)
        result = decide(bases, changed_since)
    lines = "".join(f"{key}={'true' if value else 'false'}\n" for key, value in result.items())
    print(lines, end="")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write(lines)


if __name__ == "__main__":
    main()
