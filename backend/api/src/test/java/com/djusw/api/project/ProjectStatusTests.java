package com.djusw.api.project;

import com.djusw.api.security.CurrentUser;
import com.djusw.api.support.DatabaseTest;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DatabaseTest
class ProjectStatusTests {
    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    private MockMvc mvc;
    private long leader, member, outsider, project;

    @BeforeEach
    void setUp() {
        jdbc.update("DELETE FROM capstone.audit_logs WHERE target IN (SELECT 'project:' || id FROM capstone.projects WHERE name = 'status test')");
        jdbc.update("DELETE FROM capstone.project_status_history WHERE project_id IN (SELECT id FROM capstone.projects WHERE name = 'status test')");
        jdbc.update("DELETE FROM capstone.project_members WHERE project_id IN (SELECT id FROM capstone.projects WHERE name = 'status test')");
        jdbc.update("DELETE FROM capstone.projects WHERE name = 'status test'");
        jdbc.update("DELETE FROM public.users WHERE github_id BETWEEN 987690001 AND 987690003");
        leader = addUser(987690001L);
        member = addUser(987690002L);
        outsider = addUser(987690003L);
        project = jdbc.queryForObject("INSERT INTO capstone.projects (name, created_by) VALUES ('status test', ?) RETURNING id",
                Long.class, leader);
        jdbc.update("INSERT INTO capstone.project_members (project_id, user_id, role) VALUES (?, ?, 'LEADER'), (?, ?, 'MEMBER')",
                project, leader, project, member);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void leaderMovesForwardAndBackAndHistoryIsNewestFirst() throws Exception {
        change(leader, CurrentUser.Role.STUDENT, "{\"status\":\"DEVELOPMENT\",\"memo\":\"  시작  \"}")
                .andExpect(status().isNoContent());
        change(leader, CurrentUser.Role.STUDENT, "{\"status\":\"PLANNING\"}").andExpect(status().isNoContent());
        assertEquals("PLANNING", currentStatus());
        history(member, CurrentUser.Role.STUDENT).andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].from_status").value("DEVELOPMENT"))
                .andExpect(jsonPath("$.items[0].to_status").value("PLANNING"))
                .andExpect(jsonPath("$.items[0].memo").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.items[1].memo").value("시작"))
                .andExpect(jsonPath("$.items[1].changed_by_name").value("학생"))
                .andExpect(jsonPath("$.items[1].changed_at").isString());
    }

    @Test
    void onlyLeaderAndOperatorsCanChange() throws Exception {
        for (long id : List.of(member, outsider)) {
            change(id, CurrentUser.Role.STUDENT, "{\"status\":\"DONE\"}").andExpect(status().isForbidden());
        }
        change(outsider, CurrentUser.Role.PROFESSOR, "{\"status\":\"DONE\"}").andExpect(status().isForbidden());
        assertEquals("PLANNING", currentStatus());
        assertEquals(0, historyCount());
        change(outsider, CurrentUser.Role.ADMIN, "{\"status\":\"DONE\"}").andExpect(status().isNoContent());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM capstone.audit_logs WHERE target = ? AND action = 'PROJECT_STATUS_CHANGE'",
                Integer.class, "project:" + project));
    }

    @Test
    void rejectsInvalidRequestsAndArchivedProjects() throws Exception {
        for (String body : List.of("{}", "{\"status\":\"WRONG\"}", "{\"status\":\"PLANNING\"}",
                "{\"status\":\"DONE\",\"memo\":1}", "{\"status\":\"DONE\",\"memo\":\"" + "a".repeat(501) + "\"}",
                "{\"status\":\"DONE\",\"other\":1}")) {
            change(leader, CurrentUser.Role.STUDENT, body).andExpect(status().isBadRequest());
        }
        jdbc.update("UPDATE capstone.projects SET archived_at = now() WHERE id = ?", project);
        change(leader, CurrentUser.Role.STUDENT, "{\"status\":\"DONE\"}").andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("project_archived"));
        assertEquals(0, historyCount());
    }

    @Test
    void historyFollowsPublicReadPermission() throws Exception {
        history(outsider, CurrentUser.Role.STUDENT).andExpect(status().isForbidden());
        history(outsider, CurrentUser.Role.PROFESSOR).andExpect(status().isOk());
        jdbc.update("UPDATE capstone.projects SET visibility = 'STUDENTS' WHERE id = ?", project);
        history(outsider, CurrentUser.Role.STUDENT).andExpect(status().isOk());
    }

    private String currentStatus() {
        return jdbc.queryForObject("SELECT status FROM capstone.projects WHERE id = ?", String.class, project);
    }

    private int historyCount() {
        return jdbc.queryForObject("SELECT count(*) FROM capstone.project_status_history WHERE project_id = ?",
                Integer.class, project);
    }

    private long addUser(long githubId) {
        return jdbc.queryForObject("INSERT INTO public.users (github_id, login, name, role) VALUES (?, ?, '학생', 'STUDENT') RETURNING id",
                Long.class, githubId, "status-" + githubId);
    }

    private ResultActions change(long id, CurrentUser.Role role, String body) throws Exception {
        var session = session(id, role);
        String response = mvc.perform(get("/api/me").session(session)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String token = new ObjectMapper().readTree(response).get("csrf_token").asString();
        return mvc.perform(post("/api/projects/{id}/status", project).session(session)
                .header("X-CSRF-Token", token).contentType("application/json").content(body));
    }

    private ResultActions history(long id, CurrentUser.Role role) throws Exception {
        return mvc.perform(get("/api/projects/{id}/status-history", project).session(session(id, role)));
    }

    private MockHttpSession session(long id, CurrentUser.Role role) {
        var auth = UsernamePasswordAuthenticationToken.authenticated(new CurrentUser(id, role), null, List.of());
        var session = new MockHttpSession();
        var security = SecurityContextHolder.createEmptyContext();
        security.setAuthentication(auth);
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, security);
        return session;
    }
}
