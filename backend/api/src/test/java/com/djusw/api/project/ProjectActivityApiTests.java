package com.djusw.api.project;

import com.djusw.api.security.CurrentUser;
import com.djusw.api.support.DatabaseTest;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@DatabaseTest
class ProjectActivityApiTests {
    private static final long IDS = 987780000L;
    private static final long REPO = IDS + 10;
    private static final long SECOND_REPO = IDS + 11;
    private static final long OTHER_REPO = IDS + 12;
    private static final String LINKED_AT = "2026-11-05T00:00:00Z";
    private static final String IN_RANGE = "2026-11-07T00:00:00Z";
    private static final String REPO_URL = "https://github.com/activity-fixture/repo";

    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    private MockMvc mvc;
    private CurrentUser leader, removed, outsider;
    private long project, otherProject;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        leader = student(IDS + 1, "leader", "팀장");
        removed = student(IDS + 2, "removed", "제외 팀원");
        outsider = student(IDS + 3, "outsider", "다른 팀원");
        project = project("activity-test-public", "STUDENTS");
        otherProject = project("activity-test-team", "TEAM");
        jdbc.update("""
                INSERT INTO capstone.project_members (project_id, user_id, role, removed_at)
                VALUES (?, ?, 'LEADER', NULL), (?, ?, 'MEMBER', now()), (?, ?, 'LEADER', NULL)
                """, project, leader.id(), project, removed.id(), otherProject, leader.id());
        jdbc.update("""
                INSERT INTO public.installations (installation_id, account_login, account_id, account_type,
                                                  repo_selection, status, installed_at)
                VALUES (?, 'activity-fixture', ?, 'Organization', 'selected', 'ACTIVE', now())
                """, IDS, IDS);
        repo(REPO, "repo", true);
        repo(SECOND_REPO, "second-repo", false);
        repo(OTHER_REPO, "other-repo", false);
        link(project, REPO, LINKED_AT);
        link(project, SECOND_REPO, LINKED_AT);
        link(otherProject, OTHER_REPO, LINKED_AT);
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM capstone.project_repos WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.project_members WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.projects WHERE id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM public.activities WHERE repo_id IN (?, ?, ?)", REPO, SECOND_REPO, OTHER_REPO);
        jdbc.update("DELETE FROM public.repos WHERE installation_id = ?", IDS);
        jdbc.update("DELETE FROM public.installations WHERE installation_id = ?", IDS);
        jdbc.update("DELETE FROM public.users WHERE github_id IN (?, ?, ?)", IDS + 1, IDS + 2, IDS + 3);
    }

    @Test
    void combinesFiltersWithinTheProjectRepositoryScope() throws Exception {
        activity(REPO, "PR", "1", "former-login", IN_RANGE);
        activity(REPO, "ISSUE", "2", "former-login", IN_RANGE);
        activity(REPO, "PR", "3", "current-login", IN_RANGE);
        activity(REPO, "PR", "4", "former-login", LINKED_AT);
        activity(SECOND_REPO, "PR", "5", "former-login", IN_RANGE);
        activity(OTHER_REPO, "PR", "6", "former-login", IN_RANGE);

        String filtered = path(project) + "?from=2026-11-07&to=2026-11-07&kind=PR&actor=former-login";
        call(get(filtered), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("5", "1")))
                .andExpect(jsonPath("$.items[1].actor_name").value("팀장"))
                .andExpect(jsonPath("$.total").value(2));
        call(get(filtered).param("repo_id", Long.toString(REPO)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("1")))
                .andExpect(jsonPath("$.total").value(1));
        call(get(path(project)).param("repo_id", Long.toString(OTHER_REPO)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void paginatesByNewestTimestampThenDescendingIdAndKeepsTotal() throws Exception {
        String sha = "a".repeat(40);
        String commitUrl = REPO_URL + "/commit/" + sha;
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, occurred_at, url)
                VALUES (?, 'COMMIT', ?, ?, ?)
                """, REPO, sha, OffsetDateTime.parse(IN_RANGE), commitUrl);
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, occurred_at)
                SELECT ?, 'COMMIT', 'commit-' || n, TIMESTAMPTZ '2026-11-06T00:00:00Z'
                FROM generate_series(1, 50) n
                ORDER BY n
                """, REPO);

        call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(50))
                .andExpect(jsonPath("$.total").value(51))
                .andExpect(jsonPath("$.items", hasSize(50)))
                .andExpect(jsonPath("$.items[0].ref").value(sha))
                .andExpect(jsonPath("$.items[0].url").value(commitUrl))
                .andExpect(jsonPath("$.items[1].ref").value("commit-50"))
                .andExpect(jsonPath("$.items[49].ref").value("commit-2"));
        call(get(path(project)).param("page", "2"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(2))
                .andExpect(jsonPath("$.total").value(51))
                .andExpect(jsonPath("$.items[*].ref", contains("commit-1")));
        call(get(path(project)).param("page", "3"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.total").value(51));
        call(get(path(project)).param("page", "2").param("size", "1"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("commit-50")))
                .andExpect(jsonPath("$.total").value(51));
    }

    @Test
    void includesBothSeoulDatesAtTheirUtcBoundaries() throws Exception {
        activity(REPO, "COMMIT", "before", "leader", "2026-11-06T14:59:59.999999Z");
        activity(REPO, "COMMIT", "first", "leader", "2026-11-06T15:00:00Z");
        activity(REPO, "COMMIT", "last", "leader", "2026-11-07T14:59:59.999999Z");
        activity(REPO, "COMMIT", "after", "leader", "2026-11-07T15:00:00Z");

        var url = path(project);
        call(get(url).param("from", "2026-11-07").param("to", "2026-11-07"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("last", "first")))
                .andExpect(jsonPath("$.total").value(2));
        call(get(url).param("from", "2026-11-07"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("after", "last", "first")));
        call(get(url).param("to", "2026-11-07"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("last", "first", "before")));
    }

    @Test
    void rejectsInvalidKindsDatesAndPagination() throws Exception {
        for (String query : List.of("kind=BOGUS", "from=2026-11-08&to=2026-11-07", "from=2026-02-30",
                "to=2026-1-07", "page=0", "size=0", "size=51", "repo_id=text")) {
            call(get(path(project) + "?" + query), leader).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value("invalid_request"));
        }
    }

    @Test
    void cutsOffUnlinkedRepositoryAndDoesNotDuplicateActivitiesAfterRelinking() throws Exception {
        jdbc.update("UPDATE capstone.project_repos SET unlinked_at = ? WHERE project_id = ? AND github_repo_id = ?",
                OffsetDateTime.parse(IN_RANGE), project, REPO);
        activity(REPO, "COMMIT", "before-initial-link", "leader", "2026-11-04T00:00:00Z");
        activity(REPO, "COMMIT", "at-unlink", "leader", IN_RANGE);
        activity(REPO, "COMMIT", "after-unlink", "leader", "2026-11-07T00:00:01Z");

        call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("at-unlink", "before-initial-link")))
                .andExpect(jsonPath("$.total").value(2));
        link(project, REPO, "2026-11-08T00:00:00Z");
        call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].ref", contains("after-unlink", "at-unlink", "before-initial-link")))
                .andExpect(jsonPath("$.total").value(3));
    }

    @Test
    void outsiderCanReadPublicProjectPrivateRepositoryWithExactlyTheActivityFields() throws Exception {
        long id = jdbc.queryForObject("""
                INSERT INTO public.activities (repo_id, kind, ref, title, state, actor_github_id, actor_login,
                                               occurred_at, merged_at, url)
                VALUES (?, 'PR', '42', 'Example change', 'merged', ?, 'old-login',
                        TIMESTAMPTZ '2026-11-07T00:00:00Z', TIMESTAMPTZ '2026-11-07T12:00:00Z', ?)
                RETURNING id
                """, Long.class, REPO, IDS + 2, REPO_URL + "/pull/42");

        call(get(path(project)).param("size", "1"), outsider).andExpect(status().isOk())
                .andExpect(content().json("""
                        {
                          "items": [{
                            "id": %d,
                            "kind": "PR",
                            "ref": "42",
                            "parent_ref": null,
                            "title": "Example change",
                            "state": "merged",
                            "actor_login": "old-login",
                            "actor_name": "제외 팀원",
                            "repo_full_name": "activity-fixture/repo",
                            "occurred_at": "2026-11-07T00:00:00Z",
                            "merged_at": "2026-11-07T12:00:00Z",
                            "url": "%s/pull/42"
                          }],
                          "page": 1,
                          "size": 1,
                          "total": 1
                        }
                        """.formatted(id, REPO_URL), JsonCompareMode.STRICT));
        call(get(path(otherProject)), outsider).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("forbidden"));
        call(get(path(otherProject)), leader).andExpect(status().isOk());
        jdbc.update("UPDATE capstone.projects SET visibility = 'TEAM' WHERE id = ?", project);
        call(get(path(project)), removed).andExpect(status().isForbidden());
        mvc.perform(get(path(project))).andExpect(status().isUnauthorized());
    }

    @Test
    void preservesReviewNullsAndUsesOnlyProjectMemberGithubIdsForNames() throws Exception {
        String reviewUrl = REPO_URL + "/pull/42#pullrequestreview-99";
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, parent_ref, state, actor_login, occurred_at, url)
                VALUES (?, 'REVIEW', '99', '42', 'approved', 'removed', ?, ?)
                """, REPO, OffsetDateTime.parse(IN_RANGE), reviewUrl);
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, actor_github_id, actor_login, occurred_at, url)
                VALUES (?, 'ISSUE', '7', ?, 'outsider', ?, ?)
                """, REPO, IDS + 3, OffsetDateTime.parse(IN_RANGE), REPO_URL + "/issues/7");

        call(get(path(project)).param("kind", "REVIEW").param("actor", "removed"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].ref").value("99"))
                .andExpect(jsonPath("$.items[0].parent_ref").value("42"))
                .andExpect(jsonPath("$.items[0].title").value(nullValue()))
                .andExpect(jsonPath("$.items[0].actor_name").value(nullValue()))
                .andExpect(jsonPath("$.items[0].url").value(reviewUrl));
        call(get(path(project)).param("kind", "ISSUE"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].actor_name").value(nullValue()))
                .andExpect(jsonPath("$.items[0].url").value(REPO_URL + "/issues/7"));
    }

    private CurrentUser student(long githubId, String login, String name) {
        long id = jdbc.queryForObject("""
                INSERT INTO public.users (github_id, login, name, role) VALUES (?, ?, ?, 'STUDENT') RETURNING id
                """, Long.class, githubId, login, name);
        return new CurrentUser(id, CurrentUser.Role.STUDENT);
    }

    private long project(String name, String visibility) {
        return jdbc.queryForObject("""
                INSERT INTO capstone.projects (name, created_by, visibility) VALUES (?, ?, ?) RETURNING id
                """, Long.class, name, leader.id(), visibility);
    }

    private void repo(long repoId, String name, boolean isPrivate) {
        jdbc.update("""
                INSERT INTO public.repos (repo_id, installation_id, full_name, is_private, status)
                VALUES (?, ?, ?, ?, 'LINKED')
                """, repoId, IDS, "activity-fixture/" + name, isPrivate);
    }

    private void link(long projectId, long repoId, String linkedAt) {
        jdbc.update("""
                INSERT INTO capstone.project_repos (project_id, github_repo_id, linked_by, linked_at) VALUES (?, ?, ?, ?)
                """, projectId, repoId, leader.id(), OffsetDateTime.parse(linkedAt));
    }

    private void activity(long repoId, String kind, String ref, String actorLogin, String occurredAt) {
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, actor_github_id, actor_login, occurred_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """, repoId, kind, ref, IDS + 1, actorLogin, OffsetDateTime.parse(occurredAt));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, CurrentUser user) throws Exception {
        return mvc.perform(request.with(authentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()))));
    }

    private static String path(long projectId) {
        return "/api/projects/" + projectId + "/activities";
    }
}
