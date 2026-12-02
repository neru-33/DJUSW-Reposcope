package com.djusw.api.project;

import com.djusw.api.security.CurrentUserService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ProjectStatsController {
    private final CurrentUserService users;
    private final ProjectStatsService stats;

    ProjectStatsController(CurrentUserService users, ProjectStatsService stats) {
        this.users = users;
        this.stats = stats;
    }

    @GetMapping("/api/projects/{id}/stats")
    ProjectStatsService.Stats stats(@PathVariable long id,
                                    @RequestParam(required = false) String from,
                                    @RequestParam(required = false) String to) {
        return stats.stats(users.requireCompletedProfile(), id, from, to);
    }
}
