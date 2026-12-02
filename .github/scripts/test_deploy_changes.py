import pathlib
import unittest

import deploy_changes as dc

BOTH = {"backend", "web"}


class ClassifyTests(unittest.TestCase):
    def test_frontend_only(self):
        self.assertEqual(dc.classify(["frontend/src/main.tsx", "frontend/package-lock.json"]), {"web"})

    def test_backend_only(self):
        for path in (
            "backend/api/src/main/java/A.java",
            "backend/worker/events.py",
            "backend/migrations/V11__x.sql",
            "infra/deploy/compose.yml",
            ".dockerignore",
        ):
            self.assertEqual(dc.classify([path]), {"backend"}, path)

    def test_both(self):
        self.assertEqual(dc.classify(["frontend/src/a.ts", "backend/api/build.gradle"]), BOTH)

    def test_documents_only(self):
        paths = ["README.md", "docs/api-spec.md", "frontend/README.md", "backend/api/README.md", "infra/README.md"]
        self.assertEqual(dc.classify(paths), set())

    def test_documents_with_code(self):
        self.assertEqual(dc.classify(["frontend/README.md", "frontend/src/a.ts"]), {"web"})

    def test_not_deployed_by_this_workflow(self):
        self.assertEqual(dc.classify(["webhook/src/handler.py", "infra/envs/prod/main.tf"]), set())

    def test_workflow_change_deploys_both(self):
        self.assertEqual(dc.classify([".github/workflows/deploy.yml"]), BOTH)


class HistoryTests(unittest.TestCase):
    def job(self, component, conclusion, at):
        return {"name": dc.JOB_NAMES[component], "conclusion": conclusion, "completed_at": at}

    def test_each_component_uses_its_own_last_success(self):
        runs = [
            ({"head_sha": "new"}, [self.job("backend", "failure", "3"), self.job("web", "skipped", "3")]),
            ({"head_sha": "mid"}, [self.job("web", "success", "2")]),
            ({"head_sha": "old"}, [self.job("backend", "success", "1"), self.job("web", "success", "1")]),
        ]
        self.assertEqual(dc.last_deployed(runs), {"backend": "old", "web": "mid"})

    def test_pending_backend_change_is_not_lost(self):
        # 백엔드 배포가 취소되거나 실패한 뒤 화면만 바뀐 push가 와도 백엔드를 함께 배포한다.
        changes = {"old": ["backend/api/A.java", "frontend/a.ts"], "mid": ["frontend/a.ts"]}
        result = dc.decide({"backend": "old", "web": "mid"}, changes.get)
        self.assertEqual(result, {"backend": True, "web": True})

    def test_no_record_or_unknown_commit_deploys(self):
        self.assertEqual(dc.decide({}, lambda base: []), {"backend": True, "web": True})
        self.assertEqual(dc.decide({"backend": "x", "web": "x"}, lambda base: None), {"backend": True, "web": True})


class WorkflowTests(unittest.TestCase):
    def test_job_names_match_workflow(self):
        workflow = pathlib.Path(__file__).parents[1] / "workflows" / "deploy.yml"
        text = workflow.read_text(encoding="utf-8")
        for name in dc.JOB_NAMES.values():
            self.assertIn(f"name: {name}\n", text)


if __name__ == "__main__":
    unittest.main()
