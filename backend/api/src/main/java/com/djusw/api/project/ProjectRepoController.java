package com.djusw.api.project;

import com.djusw.api.error.ApiException;
import com.djusw.api.security.CurrentUserService;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/projects/{id}")
class ProjectRepoController {
    private final CurrentUserService users;
    private final ProjectRepoService repos;

    ProjectRepoController(CurrentUserService users, ProjectRepoService repos) {
        this.users = users;
        this.repos = repos;
    }

    @GetMapping("/repos")
    ProjectRepoService.Items list(@PathVariable long id) {
        return repos.list(users.requireCompletedProfile(), id);
    }

    @GetMapping("/repo-candidates")
    ProjectRepoService.Candidates candidates(@PathVariable long id) {
        return repos.candidates(users.requireCompletedProfile(), id);
    }

    @PostMapping("/repos")
    @ResponseStatus(HttpStatus.CREATED)
    void link(@PathVariable long id, @RequestBody Map<String, JsonNode> fields) {
        var user = users.requireCompletedProfile();
        JsonNode repoId = fields.get("repo_id");
        if (fields.size() != 1 || repoId == null || !repoId.isIntegralNumber()
                || !repoId.canConvertToLong() || repoId.asLong() <= 0)
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", "저장소 ID를 확인하세요.");
        repos.link(user, id, repoId.asLong());
    }

    @PostMapping("/repos/{repo_id}/primary")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void setPrimary(@PathVariable long id, @PathVariable("repo_id") long repoId) {
        repos.setPrimary(users.requireCompletedProfile(), id, repoId);
    }

    @DeleteMapping("/repos/{repo_id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unlink(@PathVariable long id, @PathVariable("repo_id") long repoId) {
        repos.unlink(users.requireCompletedProfile(), id, repoId);
    }

    @GetMapping("/readme")
    ProjectRepoService.Readme readme(@PathVariable long id) {
        return repos.readme(users.requireCompletedProfile(), id);
    }
}
