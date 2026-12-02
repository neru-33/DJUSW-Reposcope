package com.djusw.api.project;

import com.djusw.api.security.CurrentUser;
import com.djusw.api.support.DatabaseTest;
import com.jayway.jsonpath.JsonPath;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@DatabaseTest
class ProjectStatsApiTests {
    private static final long IDS = 987790000L;
    private static final long REPO = IDS + 10;
    private static final long SECOND_REPO = IDS + 11;
    private static final long OTHER_REPO = IDS + 12;
    /** 한국 시간 2026-11-11(수) 12:00. 이번 주는 2026-11-09(월)에 시작한다. */
    private static final Instant NOW = Instant.parse("2026-11-11T03:00:00Z");
    private static final List<String> KINDS = List.of("COMMIT", "PR", "ISSUE", "REVIEW");
    private static final Map<String, String> FIELDS = Map.of(
            "COMMIT", "commits", "PR", "pull_requests", "ISSUE", "issues", "REVIEW", "reviews");

    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean Clock operatorClock;
    private MockMvc mvc;
    private CurrentUser leader, member, removed, outsider;
    private long project, otherProject;

    @BeforeEach
    void setUp() {
        when(operatorClock.instant()).thenReturn(NOW);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        leader = student(IDS + 1, "leader", "팀장");
        removed = student(IDS + 2, "removed", "제외 팀원");
        outsider = student(IDS + 3, "outsider", "다른 팀원");
        member = student(IDS + 4, "member", "가팀원");
        project = project("stats-test-public", "STUDENTS");
        otherProject = project("stats-test-team", "TEAM");
        jdbc.update("""
                INSERT INTO capstone.project_members (project_id, user_id, role, removed_at)
                VALUES (?, ?, 'LEADER', NULL), (?, ?, 'MEMBER', NULL), (?, ?, 'MEMBER', now()), (?, ?, 'LEADER', NULL)
                """, project, leader.id(), project, member.id(), project, removed.id(), otherProject, leader.id());
        jdbc.update("""
                INSERT INTO public.installations (installation_id, account_login, account_id, account_type,
                                                  repo_selection, status, installed_at)
                VALUES (?, 'stats-fixture', ?, 'Organization', 'selected', 'ACTIVE', now())
                """, IDS, IDS);
        repo(REPO, "repo", true);
        repo(SECOND_REPO, "second-repo", false);
        repo(OTHER_REPO, "other-repo", false);
        link(project, REPO, "2026-10-01T00:00:00Z");
        link(project, SECOND_REPO, "2026-10-01T00:00:00Z");
        link(otherProject, OTHER_REPO, "2026-10-01T00:00:00Z");
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM capstone.project_repos WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.project_members WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.projects WHERE id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM public.activities WHERE repo_id IN (?, ?, ?)", REPO, SECOND_REPO, OTHER_REPO);
        jdbc.update("DELETE FROM public.repos WHERE installation_id = ?", IDS);
        jdbc.update("DELETE FROM public.installations WHERE installation_id = ?", IDS);
        jdbc.update("DELETE FROM public.users WHERE github_id BETWEEN ? AND ?", IDS + 1, IDS + 4);
    }

    /** 주는 10-19, 10-26(활동 없음), 11-02, 11-09(이번 주)다. */
    private void sampleActivities() {
        activity(REPO, "COMMIT", "c1", IDS + 1, "2026-10-20T01:00:00Z", null, null);
        activity(REPO, "COMMIT", "c2", IDS + 4, "2026-11-08T14:59:59.999999Z", null, null);
        activity(SECOND_REPO, "COMMIT", "c3", IDS + 4, "2026-11-08T15:00:00Z", null, null);
        activity(REPO, "PR", "1", IDS + 1, "2026-11-03T00:00:00Z", "merged", "2026-11-10T00:00:00Z");
        activity(REPO, "PR", "2", IDS + 2, "2026-11-04T00:00:00Z", "open", null);
        activity(REPO, "ISSUE", "3", null, "2026-11-10T00:00:00Z", "open", null);
        activity(SECOND_REPO, "REVIEW", "4", IDS + 3, "2026-11-10T01:00:00Z", "approved", null);
        activity(OTHER_REPO, "COMMIT", "other", IDS + 1, "2026-11-10T00:00:00Z", null, null);
    }

    @Test
    void aggregatesTheWholePeriodFromTheFirstActiveWeekToThisWeek() throws Exception {
        sampleActivities();

        String body = call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(3))
                .andExpect(jsonPath("$.summary.pull_requests").value(2))
                .andExpect(jsonPath("$.summary.issues").value(1))
                .andExpect(jsonPath("$.summary.reviews").value(1))
                .andExpect(jsonPath("$.summary.open_pull_requests").value(1))
                .andExpect(jsonPath("$.summary.merged_pull_requests").value(1))
                .andExpect(jsonPath("$.summary.last_activity_at").value("2026-11-10T01:00:00Z"))
                .andExpect(jsonPath("$.weekly[*].week_start",
                        contains("2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09")))
                .andExpect(jsonPath("$.weekly[*].commits", contains(1, 0, 1, 1)))
                .andExpect(jsonPath("$.weekly[*].pull_requests", contains(0, 0, 2, 0)))
                .andExpect(jsonPath("$.weekly[*].merged_pull_requests", contains(0, 0, 0, 1)))
                .andExpect(jsonPath("$.weekly[*].issues", contains(0, 0, 0, 1)))
                .andExpect(jsonPath("$.weekly[*].reviews", contains(0, 0, 0, 1)))
                .andExpect(jsonPath("$.members[*].name", contains("가팀원", "제외 팀원", "팀장")))
                .andExpect(jsonPath("$.members[*].commits", contains(2, 0, 1)))
                .andExpect(jsonPath("$.members[*].pull_requests", contains(0, 1, 1)))
                .andExpect(jsonPath("$.unlinked_actors.issues").value(1))
                .andExpect(jsonPath("$.unlinked_actors.reviews").value(1))
                .andReturn().getResponse().getContentAsString();
        assertMembersAndUnlinkedAddUpToSummary(body);
        assertMatchesActivityList(body, null, null);
    }

    @Test
    void limitsEveryMetricToTheRequestedSeoulDates() throws Exception {
        sampleActivities();

        String body = call(get(path(project)).param("from", "2026-11-03").param("to", "2026-11-09"), leader)
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {
                          "summary": {
                            "commits": 2, "pull_requests": 2, "issues": 0, "reviews": 0,
                            "open_pull_requests": 1, "merged_pull_requests": 0,
                            "last_activity_at": "2026-11-08T15:00:00Z"
                          },
                          "weekly": [
                            { "week_start": "2026-11-02", "commits": 1, "pull_requests": 2,
                              "merged_pull_requests": 0, "issues": 0, "reviews": 0 },
                            { "week_start": "2026-11-09", "commits": 1, "pull_requests": 0,
                              "merged_pull_requests": 0, "issues": 0, "reviews": 0 }
                          ],
                          "members": [
                            { "user_id": %d, "name": "가팀원", "login": "member",
                              "pull_requests": 0, "reviews": 0, "issues": 0, "commits": 2 },
                            { "user_id": %d, "name": "제외 팀원", "login": "removed",
                              "pull_requests": 1, "reviews": 0, "issues": 0, "commits": 0 },
                            { "user_id": %d, "name": "팀장", "login": "leader",
                              "pull_requests": 1, "reviews": 0, "issues": 0, "commits": 0 }
                          ],
                          "unlinked_actors": { "pull_requests": 0, "reviews": 0, "issues": 0, "commits": 0 }
                        }
                        """.formatted(member.id(), removed.id(), leader.id()), JsonCompareMode.STRICT))
                .andReturn().getResponse().getContentAsString();
        assertMembersAndUnlinkedAddUpToSummary(body);
        assertMatchesActivityList(body, "2026-11-03", "2026-11-09");
    }

    @Test
    void boundsWeeksByOneSidedAndFutureDatesAndOmitsInactiveRemovedMembers() throws Exception {
        sampleActivities();

        call(get(path(project)).param("from", "2026-11-09"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.weekly[*].week_start", contains("2026-11-09")))
                .andExpect(jsonPath("$.summary.merged_pull_requests").value(1))
                .andExpect(jsonPath("$.members[*].name", contains("가팀원", "팀장")));
        call(get(path(project)).param("to", "2026-11-02"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.weekly[*].week_start", contains("2026-10-19", "2026-10-26", "2026-11-02")))
                .andExpect(jsonPath("$.weekly[*].commits", contains(1, 0, 0)))
                .andExpect(jsonPath("$.summary.commits").value(1));
        call(get(path(project)).param("to", "2027-01-31"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.weekly", hasSize(4)))
                .andExpect(jsonPath("$.weekly[3].week_start").value("2026-11-09"));
        call(get(path(project)).param("from", "2026-11-04").param("to", "2026-11-04"), leader)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.weekly[*].week_start", contains("2026-11-02")))
                .andExpect(jsonPath("$.weekly[0].pull_requests").value(1));
    }

    @Test
    void returnsZerosAndCurrentMembersForAProjectWithoutActivity() throws Exception {
        call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(0))
                .andExpect(jsonPath("$.summary.merged_pull_requests").value(0))
                .andExpect(jsonPath("$.summary.last_activity_at").value(nullValue()))
                .andExpect(jsonPath("$.weekly").isEmpty())
                .andExpect(jsonPath("$.members[*].name", contains("가팀원", "팀장")))
                .andExpect(jsonPath("$.members[*].commits", contains(0, 0)))
                .andExpect(jsonPath("$.unlinked_actors.commits").value(0));
        call(get(path(project)).param("from", "2026-11-02").param("to", "2026-11-15"), leader)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.weekly[*].week_start", contains("2026-11-02", "2026-11-09")))
                .andExpect(jsonPath("$.weekly[*].commits", contains(0, 0)));
    }

    @Test
    void countsUnlinkedRepositoriesUntilUnlinkAndNeverTwiceAfterRelinking() throws Exception {
        jdbc.update("UPDATE capstone.project_repos SET unlinked_at = ? WHERE project_id = ? AND github_repo_id = ?",
                OffsetDateTime.parse("2026-11-05T00:00:00Z"), project, REPO);
        activity(REPO, "COMMIT", "before", IDS + 1, "2026-11-04T00:00:00Z", null, null);
        activity(REPO, "COMMIT", "after", IDS + 1, "2026-11-06T00:00:00Z", null, null);
        activity(REPO, "PR", "10", IDS + 1, "2026-11-03T00:00:00Z", "merged", "2026-11-04T00:00:00Z");
        activity(REPO, "PR", "11", IDS + 1, "2026-11-04T00:00:00Z", "merged", "2026-11-06T00:00:00Z");

        String unlinked = call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(1))
                .andExpect(jsonPath("$.summary.pull_requests").value(2))
                .andExpect(jsonPath("$.summary.merged_pull_requests").value(1))
                .andExpect(jsonPath("$.weekly[*].commits", contains(1, 0)))
                .andExpect(jsonPath("$.weekly[*].merged_pull_requests", contains(1, 0)))
                .andReturn().getResponse().getContentAsString();
        assertMembersAndUnlinkedAddUpToSummary(unlinked);
        assertMatchesActivityList(unlinked, null, null);

        link(project, REPO, "2026-11-08T00:00:00Z");
        String relinked = call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(2))
                .andExpect(jsonPath("$.summary.pull_requests").value(2))
                .andExpect(jsonPath("$.summary.merged_pull_requests").value(2))
                .andExpect(jsonPath("$.weekly[*].commits", contains(2, 0)))
                .andExpect(jsonPath("$.weekly[*].pull_requests", contains(2, 0)))
                .andExpect(jsonPath("$.weekly[*].merged_pull_requests", contains(2, 0)))
                .andExpect(jsonPath("$.members[*].commits", contains(0, 2)))
                .andReturn().getResponse().getContentAsString();
        assertMembersAndUnlinkedAddUpToSummary(relinked);
        assertMatchesActivityList(relinked, null, null);
    }

    @Test
    void outsiderReadsOnlyPublicProjectsAndInvalidDatesAreRejected() throws Exception {
        sampleActivities();

        call(get(path(project)), outsider).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(3));
        call(get(path(otherProject)), outsider).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("forbidden"));
        call(get(path(otherProject)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.commits").value(1));
        jdbc.update("UPDATE capstone.projects SET visibility = 'TEAM' WHERE id = ?", project);
        call(get(path(project)), removed).andExpect(status().isForbidden());
        mvc.perform(get(path(project))).andExpect(status().isUnauthorized());
        for (String query : List.of("from=2026-11-08&to=2026-11-07", "from=2026-02-30", "to=2026-1-07")) {
            call(get(path(project) + "?" + query), leader).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value("invalid_request"));
        }
    }

    private void assertMembersAndUnlinkedAddUpToSummary(String body) {
        for (String field : FIELDS.values()) {
            List<Integer> members = JsonPath.read(body, "$.members[*]." + field);
            int unlinked = JsonPath.read(body, "$.unlinked_actors." + field);
            int summary = JsonPath.read(body, "$.summary." + field);
            assertThat(members.stream().mapToInt(Integer::intValue).sum() + unlinked).as(field).isEqualTo(summary);
        }
    }

    /** 주간 추이의 각 칸과 팀원별 수가 같은 기간·종류로 조회한 활동 목록과 같은지 확인한다. */
    private void assertMatchesActivityList(String body, String from, String to) throws Exception {
        List<Map<String, Object>> weeks = JsonPath.read(body, "$.weekly");
        for (var week : weeks) {
            LocalDate start = LocalDate.parse((String) week.get("week_start"));
            LocalDate end = start.plusDays(6);
            if (from != null && start.isBefore(LocalDate.parse(from))) start = LocalDate.parse(from);
            if (to != null && end.isAfter(LocalDate.parse(to))) end = LocalDate.parse(to);
            for (String kind : KINDS) {
                String list = call(get(activityPath(project)).param("from", start.toString())
                        .param("to", end.toString()).param("kind", kind), leader)
                        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
                int total = JsonPath.read(list, "$.total");
                assertThat(total).as(start + " " + kind).isEqualTo(week.get(FIELDS.get(kind)));
            }
        }
        List<Map<String, Object>> members = JsonPath.read(body, "$.members");
        for (String kind : KINDS) {
            var request = get(activityPath(project)).param("kind", kind);
            if (from != null) request.param("from", from);
            if (to != null) request.param("to", to);
            String list = call(request, leader)
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            List<String> names = JsonPath.read(list, "$.items[*].actor_name");
            for (var m : members) {
                long count = names.stream().filter(n -> Objects.equals(n, m.get("name"))).count();
                assertThat(count).as(m.get("name") + " " + kind).isEqualTo(((Number) m.get(FIELDS.get(kind))).longValue());
            }
            int unlinked = JsonPath.read(body, "$.unlinked_actors." + FIELDS.get(kind));
            assertThat(names.stream().filter(Objects::isNull).count()).as("unlinked " + kind).isEqualTo((long) unlinked);
        }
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
                """, repoId, IDS, "stats-fixture/" + name, isPrivate);
    }

    private void link(long projectId, long repoId, String linkedAt) {
        jdbc.update("""
                INSERT INTO capstone.project_repos (project_id, github_repo_id, linked_by, linked_at) VALUES (?, ?, ?, ?)
                """, projectId, repoId, leader.id(), OffsetDateTime.parse(linkedAt));
    }

    private void activity(long repoId, String kind, String ref, Long actorGithubId, String occurredAt, String state,
                          String mergedAt) {
        jdbc.update("""
                INSERT INTO public.activities (repo_id, kind, ref, actor_github_id, actor_login, state, occurred_at, merged_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, repoId, kind, ref, actorGithubId, "login-" + ref, state, OffsetDateTime.parse(occurredAt),
                mergedAt == null ? null : OffsetDateTime.parse(mergedAt));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, CurrentUser user) throws Exception {
        return mvc.perform(request.with(authentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()))));
    }

    private static String path(long projectId) {
        return "/api/projects/" + projectId + "/stats";
    }

    private static String activityPath(long projectId) {
        return "/api/projects/" + projectId + "/activities";
    }
}
