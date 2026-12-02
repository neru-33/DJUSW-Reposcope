package com.djusw.api.project;

import com.djusw.api.security.CurrentUserService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ProjectActivityController {
    private final CurrentUserService users;
    private final ProjectActivityService activities;

    ProjectActivityController(CurrentUserService users, ProjectActivityService activities) {
        this.users = users;
        this.activities = activities;
    }

    @GetMapping("/api/projects/{id}/activities")
    ProjectActivityService.Page list(@PathVariable long id,
                                     @RequestParam(required = false) String from,
                                     @RequestParam(required = false) String to,
                                     @RequestParam(required = false) String kind,
                                     @RequestParam(required = false) String actor,
                                     @RequestParam(name = "repo_id", required = false) Long repoId,
                                     @RequestParam(defaultValue = "1") int page,
                                     @RequestParam(defaultValue = "50") int size) {
        return activities.list(users.requireCompletedProfile(), id, from, to, kind, actor, repoId, page, size);
    }
}
