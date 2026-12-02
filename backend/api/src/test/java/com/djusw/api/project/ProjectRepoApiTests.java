package com.djusw.api.project;

import com.djusw.api.security.CurrentUser;
import com.djusw.api.support.DatabaseTest;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

import static com.djusw.api.security.CurrentUser.Role.*;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DatabaseTest
class ProjectRepoApiTests {
    private static final long IDS = 987770000L;
    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired PlatformTransactionManager transactions;
    @Value("${app.github.install-url}") String installUrl;
    private MockMvc mvc;
    private CurrentUser leader, member, outsider, admin, root, professor;
    private long project, otherProject;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        leader = user(1, STUDENT);
        member = user(2, STUDENT);
        outsider = user(3, STUDENT);
        admin = user(4, ADMIN);
        root = user(5, SUPER_ADMIN);
        professor = user(6, PROFESSOR);
        project = project("repo-link-test", "STUDENTS");
        otherProject = project("repo-link-test-other", "TEAM");
        jdbc.update("INSERT INTO capstone.project_members (project_id, user_id, role) VALUES "
                + "(?, ?, 'LEADER'), (?, ?, 'MEMBER'), (?, ?, 'LEADER')",
                project, leader.id(), project, member.id(), otherProject, leader.id());
        jdbc.update("INSERT INTO public.installations (installation_id, account_login, account_id, account_type, "
                + "repo_selection, status, installed_at) VALUES "
                + "(?, 'repo-link-team', 1, 'User', 'selected', 'ACTIVE', now()), "
                + "(?, 'repo-link-team', 1, 'User', 'selected', 'SUSPENDED', now())", IDS, IDS + 1);
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM capstone.audit_logs WHERE target LIKE ? OR target LIKE ?",
                "project:" + project + "/repo:%", "project:" + otherProject + "/repo:%");
        jdbc.update("DELETE FROM capstone.project_repos WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.project_members WHERE project_id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM capstone.projects WHERE id IN (?, ?)", project, otherProject);
        jdbc.update("DELETE FROM public.activities WHERE repo_id BETWEEN ? AND ?", IDS + 1, IDS + 99);
        jdbc.update("DELETE FROM public.repos WHERE installation_id IN (?, ?)", IDS, IDS + 1);
        jdbc.update("DELETE FROM public.installations WHERE installation_id IN (?, ?)", IDS, IDS + 1);
        jdbc.update("DELETE FROM public.users WHERE login LIKE 'repo-link-test-user-%'");
    }

    @Test
    void checksListAndManagementPermissionsAndAuditsOperators() throws Exception {
        long first = repo(1, IDS, "LINKED", false);
        long second = repo(2, IDS, "LINKED", true);
        grant(leader, first);
        grant(admin, second);
        link(leader, project, first).andExpect(status().isCreated()).andExpect(content().string(""));
        for (var user : List.of(leader, member, admin, root, professor)) {
            call(get(path(project) + "/repos"), user).andExpect(status().isOk())
                    .andExpect(jsonPath("$.items[0].repo_id").value(first));
        }
        call(get(path(project) + "/repos"), outsider).andExpect(status().isForbidden());
        for (var user : List.of(member, outsider, professor)) {
            call(get(path(project) + "/repo-candidates"), user).andExpect(status().isForbidden());
            link(user, project, second).andExpect(status().isForbidden());
            call(post(repoPath(project, first) + "/primary"), user).andExpect(status().isForbidden());
            call(delete(repoPath(project, first)), user).andExpect(status().isForbidden());
        }
        call(get(path(project) + "/repo-candidates"), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].repo_id").value(second));
        call(get(path(project) + "/repo-candidates"), root).andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        link(admin, project, second).andExpect(status().isCreated());
        call(post(repoPath(project, second) + "/primary"), root).andExpect(status().isNoContent());
        call(delete(repoPath(project, second)), admin).andExpect(status().isNoContent());
        assertEquals(List.of("PROJECT_REPO_LINK", "PROJECT_REPO_PRIMARY", "PROJECT_REPO_UNLINK"),
                jdbc.queryForList("SELECT action FROM capstone.audit_logs WHERE target = ? ORDER BY id",
                        String.class, "project:" + project + "/repo:" + second));
    }

    @Test
    void filtersCandidatesAndChecksDuplicateBeforeEligibility() throws Exception {
        long eligible = repo(1, IDS, "LINKED", true);
        long elsewhere = repo(2, IDS, "LINKED", false);
        long here = repo(3, IDS, "LINKED", false);
        long unlinked = repo(4, IDS, "UNLINKED", false);
        long suspended = repo(5, IDS + 1, "LINKED", false);
        long inaccessible = repo(6, IDS, "LINKED", false);
        long unsynced = IDS + 7;
        grant(leader, eligible, elsewhere, here, unlinked, suspended, unsynced);
        link(leader, otherProject, elsewhere).andExpect(status().isCreated());
        link(leader, project, here).andExpect(status().isCreated());

        call(get(path(project) + "/repo-candidates"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.install_url").value(installUrl))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].repo_id").value(eligible))
                .andExpect(jsonPath("$.items[0].full_name").value("repo-link-team/repo-1"))
                .andExpect(jsonPath("$.items[0].is_private").value(true));
        jdbc.update("DELETE FROM public.user_repos WHERE user_id = ? AND repo_id IN (?, ?)",
                leader.id(), elsewhere, here);
        for (long duplicate : List.of(elsewhere, here)) {
            link(leader, project, duplicate).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("repo_already_linked"));
        }
        for (long nonCandidate : List.of(unlinked, suspended, inaccessible, unsynced)) {
            link(leader, project, nonCandidate).andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error").value("forbidden"));
        }
        link(leader, project, eligible).andExpect(status().isCreated());
    }

    @Test
    void reflectsPrivateRepoCollectionStateAndActivityInListAndDetail() throws Exception {
        long repo = repo(1, IDS, "LINKED", true);
        grant(leader, repo);
        jdbc.update("INSERT INTO public.backfill_jobs (repo_id) VALUES (?)", repo);
        link(leader, project, repo).andExpect(status().isCreated());
        call(get(path(project) + "/repos"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].repo_id").value(repo))
                .andExpect(jsonPath("$.items[0].is_private").value(true))
                .andExpect(jsonPath("$.items[0].is_primary").value(true))
                .andExpect(jsonPath("$.items[0].linked_at").isString())
                .andExpect(jsonPath("$.items[0].last_activity_at").value(nullValue()));
        expectCollectStatus("BACKFILLING");
        jdbc.update("UPDATE public.backfill_jobs SET status = 'DONE' WHERE repo_id = ?", repo);
        jdbc.update("INSERT INTO public.activities (repo_id, kind, ref, occurred_at) "
                + "VALUES (?, 'COMMIT', 'sample', '2026-11-01T03:04:05Z')", repo);
        expectCollectStatus("COLLECTING");
        call(get(path(project) + "/repos"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].last_activity_at").value("2026-11-01T03:04:05Z"));
        jdbc.update("UPDATE public.repos SET status = 'UNLINKED' WHERE repo_id = ?", repo);
        expectCollectStatus("UNLINKED");
    }

    @Test
    void promotesEarliestRemainingRepoAndExcludesActivityAfterUnlink() throws Exception {
        long first = repo(1, IDS, "LINKED", false);
        long second = repo(2, IDS, "LINKED", false);
        long third = repo(3, IDS, "LINKED", false);
        grant(leader, first, second, third);
        for (long repo : List.of(first, second, third))
            link(leader, project, repo).andExpect(status().isCreated());
        expectPrimary(first);
        call(post(repoPath(project, third) + "/primary"), leader).andExpect(status().isNoContent())
                .andExpect(content().string(""));
        expectPrimary(third);
        call(delete(repoPath(project, third)), leader).andExpect(status().isNoContent());
        expectPrimary(first);
        assertNotNull(jdbc.queryForObject("SELECT unlinked_at FROM capstone.project_repos "
                + "WHERE project_id = ? AND github_repo_id = ?", java.sql.Timestamp.class, project, third));
        jdbc.update("INSERT INTO public.activities (repo_id, kind, ref, occurred_at) "
                + "SELECT github_repo_id, 'COMMIT', 'after', unlinked_at + interval '1 second' "
                + "FROM capstone.project_repos WHERE project_id = ? AND github_repo_id = ?", project, third);
        jdbc.update("INSERT INTO public.activities (repo_id, kind, ref, occurred_at) "
                + "VALUES (?, 'COMMIT', 'before', '2000-01-01T01:00:00Z')", third);
        call(get("/api/projects").param("q", "repo-link-test"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.id == " + project + ")].last_activity_at")
                        .value(contains("2000-01-01T01:00:00Z")));
        call(post(repoPath(project, third) + "/primary"), leader).andExpect(status().isNotFound());
        call(delete(repoPath(project, third)), leader).andExpect(status().isNotFound());
        call(delete(repoPath(project, first)), leader).andExpect(status().isNoContent());
        expectPrimary(second);
        call(delete(repoPath(project, second)), leader).andExpect(status().isNoContent());
        call(get(path(project) + "/repos"), leader).andExpect(jsonPath("$.items").isEmpty());
        link(leader, project, third).andExpect(status().isCreated());
        expectPrimary(third);
    }

    @Test
    void rejectsWritesToArchivedProjectAndAllowsReads() throws Exception {
        long first = repo(1, IDS, "LINKED", false);
        long second = repo(2, IDS, "LINKED", false);
        grant(leader, first, second);
        link(leader, project, first).andExpect(status().isCreated());
        jdbc.update("UPDATE capstone.projects SET archived_at = now() WHERE id = ?", project);
        call(get(path(project) + "/repos"), member).andExpect(status().isOk());
        call(get(path(project) + "/repo-candidates"), leader).andExpect(status().isOk());
        for (var user : List.of(leader, admin)) {
            link(user, project, second).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("project_archived"));
            call(post(repoPath(project, first) + "/primary"), user).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("project_archived"));
            call(delete(repoPath(project, first)), user).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("project_archived"));
        }
        expectPrimary(first);
    }

    @Test
    void servesPrivatePrimaryReadmeWithPublicReadAccessAndReportsBothMissingReasons() throws Exception {
        long repo = repo(1, IDS, "LINKED", true);
        grant(leader, repo);
        var url = path(project) + "/readme";
        call(get(url), outsider).andExpect(status().isOk())
                .andExpect(content().json("{\"available\":false,\"reason\":\"NO_PRIMARY_REPO\"}"));
        link(leader, project, repo).andExpect(status().isCreated());
        call(get(url), outsider).andExpect(status().isOk())
                .andExpect(content().json("{\"available\":false,\"reason\":\"NOT_FOUND\"}"))
                .andExpect(jsonPath("$.markdown").doesNotExist());
        jdbc.update("INSERT INTO public.repo_readmes (repo_id, path, content) VALUES (?, ?, ?)",
                repo, "docs/README.md", "# 저장소 개요");
        call(get(url), outsider).andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.repo_full_name").value("repo-link-team/repo-1"))
                .andExpect(jsonPath("$.is_private").value(true))
                .andExpect(jsonPath("$.path").value("docs/README.md"))
                .andExpect(jsonPath("$.html_url").value("https://github.com/repo-link-team/repo-1#readme"))
                .andExpect(jsonPath("$.markdown").value("# 저장소 개요"))
                .andExpect(jsonPath("$.reason").doesNotExist());
        jdbc.update("UPDATE capstone.projects SET visibility = 'TEAM' WHERE id = ?", project);
        call(get(url), outsider).andExpect(status().isForbidden());
        call(get(url), member).andExpect(status().isOk());
        mvc.perform(get(url)).andExpect(status().isUnauthorized());
    }

    @Test
    void concurrentLinkAcrossProjectsReturnsOneSuccessAndOneConflict() throws Exception {
        long repo = repo(1, IDS, "LINKED", false);
        grant(leader, repo);
        var staged = new CountDownLatch(1);
        var commit = new CountDownLatch(1);
        var transaction = new TransactionTemplate(transactions);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var winner = executor.submit(() -> transaction.executeWithoutResult(status -> {
                try {
                    link(leader, project, repo).andExpect(status().isCreated());
                    staged.countDown();
                    assertTrue(commit.await(20, TimeUnit.SECONDS));
                } catch (Exception failure) {
                    throw new AssertionError(failure);
                }
            }));
            try {
                assertTrue(staged.await(10, TimeUnit.SECONDS));
                var loser = executor.submit(() -> link(leader, otherProject, repo).andExpect(status().isConflict())
                        .andExpect(jsonPath("$.error").value("repo_already_linked")));
                awaitBlockedInsert();
                commit.countDown();
                winner.get(10, TimeUnit.SECONDS);
                loser.get(10, TimeUnit.SECONDS);
            } finally {
                commit.countDown();
            }
        }
        assertEquals(List.of(project), jdbc.queryForList("SELECT project_id FROM capstone.project_repos "
                + "WHERE github_repo_id = ? AND unlinked_at IS NULL", Long.class, repo));
    }

    private void awaitBlockedInsert() throws InterruptedException {
        long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (System.nanoTime() < deadline) {
            if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                            + "WHERE datname = current_database() AND query LIKE ? AND wait_event = 'transactionid')",
                    Boolean.class, "INSERT INTO \"capstone\".project_repos%"))) return;
            Thread.sleep(25);
        }
        fail("동시 연결 요청이 유니크 인덱스에서 대기하지 않았습니다.");
    }

    private void expectCollectStatus(String expected) throws Exception {
        call(get(path(project) + "/repos"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].collect_status").value(expected));
        call(get(path(project)), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.repos[0].collect_status").value(expected));
    }

    private void expectPrimary(long repo) throws Exception {
        call(get(path(project) + "/repos"), leader).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.is_primary == true)].repo_id")
                        .value(contains(Math.toIntExact(repo))));
    }

    private ResultActions link(CurrentUser user, long projectId, long repo) throws Exception {
        return call(post(path(projectId) + "/repos").contentType("application/json")
                .content("{\"repo_id\":" + repo + "}"), user);
    }

    private ResultActions call(MockHttpServletRequestBuilder request, CurrentUser user) throws Exception {
        var session = new MockHttpSession();
        var security = SecurityContextHolder.createEmptyContext();
        security.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()));
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, security);
        var result = mvc.perform(get("/api/me").session(session)).andExpect(status().isOk()).andReturn();
        var token = json.readTree(result.getResponse().getContentAsByteArray()).get("csrf_token").asString();
        return mvc.perform(request.session(session).header("X-CSRF-Token", token));
    }

    private CurrentUser user(int offset, CurrentUser.Role role) {
        long id = jdbc.queryForObject("INSERT INTO public.users (github_id, login, role) VALUES (?, ?, ?) RETURNING id",
                Long.class, role == STUDENT ? IDS + offset : null, "repo-link-test-user-" + offset, role.name());
        return new CurrentUser(id, role);
    }

    private long project(String name, String visibility) {
        return jdbc.queryForObject("INSERT INTO capstone.projects (name, created_by, visibility) VALUES (?, ?, ?) RETURNING id",
                Long.class, name, leader.id(), visibility);
    }

    private long repo(int offset, long installation, String state, boolean isPrivate) {
        long id = IDS + offset;
        jdbc.update("INSERT INTO public.repos (repo_id, installation_id, full_name, is_private, status) VALUES (?, ?, ?, ?, ?)",
                id, installation, "repo-link-team/repo-" + offset, isPrivate, state);
        return id;
    }

    private void grant(CurrentUser user, long... repos) {
        for (long repo : repos)
            jdbc.update("INSERT INTO public.user_repos (user_id, repo_id, checked_at) VALUES (?, ?, now())", user.id(), repo);
    }

    private static String path(long projectId) {
        return "/api/projects/" + projectId;
    }

    private static String repoPath(long projectId, long repo) {
        return path(projectId) + "/repos/" + repo;
    }
}
