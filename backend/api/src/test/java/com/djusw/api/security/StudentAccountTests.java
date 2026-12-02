package com.djusw.api.security;

import com.djusw.api.security.CurrentUser.Role;
import com.djusw.api.support.DatabaseTest;
import java.util.EnumMap;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DatabaseTest
@Transactional
class StudentAccountTests {
    private static final String USERS = "/api/admin/users";
    private final EnumMap<Role, Long> ids = new EnumMap<>(Role.class);
    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        for (Role role : List.of(Role.STUDENT, Role.ADMIN, Role.GUEST, Role.PROFESSOR, Role.SUPER_ADMIN)) {
            ids.put(role, jdbc.queryForObject("INSERT INTO public.users (login, name, role) VALUES (?, ?, ?) RETURNING id",
                    Long.class, "test-" + role, role.name(), role.name()));
        }
    }

    @Test
    void everyEndpointRequiresAdmin() throws Exception {
        for (var request : requests(ids.get(Role.STUDENT))) {
            mvc.perform(request).andExpect(status().isUnauthorized());
        }
        for (Role role : List.of(Role.PROFESSOR, Role.STUDENT, Role.GUEST)) {
            for (var request : requests(ids.get(Role.STUDENT))) {
                mvc.perform(request.with(as(role)).with(csrf().asHeader())).andExpect(status().isForbidden())
                        .andExpect(jsonPath("$.error").value(role == Role.GUEST ? "profile_required" : "forbidden"));
            }
        }
    }

    @Test
    void bothAdminsCanListAndManageStudentsAndGuests() throws Exception {
        long total = jdbc.queryForObject("SELECT count(*) FROM public.users WHERE role IN ('STUDENT','GUEST')", Long.class);
        for (Role actor : List.of(Role.ADMIN, Role.SUPER_ADMIN)) {
            mvc.perform(get(USERS).param("size", "2").with(as(actor))).andExpect(status().isOk())
                    .andExpect(jsonPath("$.total").value(total))
                    .andExpect(jsonPath("$.items[*].role", org.hamcrest.Matchers.containsInAnyOrder("STUDENT", "GUEST")));
            for (Role target : List.of(Role.STUDENT, Role.GUEST)) {
                long id = ids.get(target);
                mvc.perform(rename(id).with(as(actor)).with(csrf().asHeader())).andExpect(status().isOk())
                        .andExpect(jsonPath("$.id").value(id)).andExpect(jsonPath("$.name").value("updated"));
                mvc.perform(post(USERS + "/{id}/disable", id).with(as(actor)).with(csrf().asHeader()))
                        .andExpect(status().isNoContent()).andExpect(content().string(""));
                assertEquals(true, disabled(id));
                mvc.perform(post(USERS + "/{id}/enable", id).with(as(actor)).with(csrf().asHeader()))
                        .andExpect(status().isNoContent()).andExpect(content().string(""));
                assertEquals(false, disabled(id));
            }
        }
    }

    @Test
    void operatorIdsAreOutsideEveryMutation() throws Exception {
        for (Role target : List.of(Role.SUPER_ADMIN, Role.ADMIN, Role.PROFESSOR)) {
            long id = ids.get(target);
            for (Role actor : List.of(Role.ADMIN, Role.SUPER_ADMIN)) {
                mvc.perform(rename(id).with(as(actor)).with(csrf().asHeader())).andExpect(status().isNotFound());
                mvc.perform(post(USERS + "/{id}/disable", id).with(as(actor)).with(csrf().asHeader()))
                        .andExpect(status().isNotFound());
                assertEquals(false, disabled(id));
                jdbc.update("UPDATE public.users SET disabled_at = now() WHERE id = ?", id);
                mvc.perform(post(USERS + "/{id}/enable", id).with(as(actor)).with(csrf().asHeader()))
                        .andExpect(status().isNotFound());
                assertEquals(true, disabled(id));
                jdbc.update("UPDATE public.users SET disabled_at = NULL WHERE id = ?", id);
            }
            assertEquals(target.name(), jdbc.queryForObject("SELECT name FROM public.users WHERE id = ?", String.class, id));
        }
    }

    @Test
    void paginatesIncompleteGuestsAndDisabledStudentsWithTheirProfileFields() throws Exception {
        long student = ids.get(Role.STUDENT);
        jdbc.update("UPDATE public.users SET student_id = '01234001', department = '테스트학과', "
                + "registered_at = '2026-10-20T01:00:00Z', disabled_at = now() WHERE id = ?", student);
        long total = jdbc.queryForObject("SELECT count(*) FROM public.users WHERE role IN ('STUDENT','GUEST')", Long.class);
        mvc.perform(get(USERS).param("size", "1").with(as(Role.ADMIN))).andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(1)).andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.total").value(total)).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(ids.get(Role.GUEST).longValue()))
                .andExpect(jsonPath("$.items[0].role").value("GUEST"))
                .andExpect(jsonPath("$.items[0].student_id").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.items[0].registered_at").value(org.hamcrest.Matchers.nullValue()));
        mvc.perform(get(USERS).param("page", "2").param("size", "1").with(as(Role.ADMIN))).andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(2)).andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.total").value(total)).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(student)).andExpect(jsonPath("$.items[0].name").value("STUDENT"))
                .andExpect(jsonPath("$.items[0].login").value("test-STUDENT")).andExpect(jsonPath("$.items[0].role").value("STUDENT"))
                .andExpect(jsonPath("$.items[0].student_id").value("01234001")).andExpect(jsonPath("$.items[0].department").value("테스트학과"))
                .andExpect(jsonPath("$.items[0].disabled").value(true)).andExpect(jsonPath("$.items[0].registered_at").value("2026-10-20T01:00:00Z"));
    }

    @Test
    void patchPreservesOmittedFieldsAndAcceptsOwnNumber() throws Exception {
        long id = ids.get(Role.STUDENT);
        mvc.perform(update(id, "{\"student_id\":\"01234002\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("STUDENT")).andExpect(jsonPath("$.student_id").value("01234002"));
        mvc.perform(update(id, "{\"name\":\"새 이름\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("새 이름")).andExpect(jsonPath("$.student_id").value("01234002"));
        mvc.perform(update(id, "{\"student_id\":\"01234002\"}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("새 이름"));
    }

    @Test
    void patchRejectsInvalidStudentNumbersAndDepartmentEdits() throws Exception {
        for (String literal : List.of("12345678", "null", "\"1234567\"", "\"123456789\"", "\"1234567a\"", "\" 12345678\"")) {
            mvc.perform(update(ids.get(Role.STUDENT), "{\"student_id\":" + literal + "}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_request"));
        }
        mvc.perform(update(ids.get(Role.STUDENT), "{\"department\":\"학과\"}")).andExpect(status().isBadRequest());
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void simultaneousPatchesWithSameNumberCommitOnlyOneProfileChange() throws Exception {
        var ready = new CountDownLatch(2);
        var start = new CountDownLatch(1);
        String body = "{\"student_id\":\"01234003\",\"name\":\"수정 완료\"}";
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = List.of(Role.STUDENT, Role.GUEST).stream().map(role -> pool.submit(() -> {
                ready.countDown();
                if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("시작 대기 시간 초과");
                return mvc.perform(update(ids.get(role), body)).andReturn();
            })).toList();
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            int successes = 0;
            for (var task : tasks) {
                var result = task.get(15, TimeUnit.SECONDS);
                var response = result.getResponse();
                if (response.getStatus() == 200) {
                    successes++;
                } else {
                    assertEquals(409, response.getStatus());
                    jsonPath("$.error").value("duplicate_student_id").match(result);
                }
            }
            assertEquals(1, successes);
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM capstone.audit_logs WHERE actor_user_id = ?",
                    Integer.class, ids.get(Role.ADMIN)));
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM public.users WHERE student_id = '01234003' AND name = '수정 완료'", Integer.class));
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM public.users WHERE id IN (?, ?) AND student_id IS NULL AND name = role",
                    Integer.class, ids.get(Role.STUDENT), ids.get(Role.GUEST)));
        } finally {
            jdbc.update("DELETE FROM capstone.audit_logs WHERE actor_user_id = ?", ids.get(Role.ADMIN));
            for (long id : ids.values()) jdbc.update("DELETE FROM public.users WHERE id = ?", id);
        }
    }

    @Test
    void auditRecordsActorActionAndTargetForSuccessfulChanges() throws Exception {
        long id = ids.get(Role.STUDENT);
        mvc.perform(update(id, "{\"name\":\"updated\",\"student_id\":\"01234005\"}")).andExpect(status().isOk());
        mvc.perform(post(USERS + "/{id}/disable", id).with(as(Role.SUPER_ADMIN)).with(csrf().asHeader()))
                .andExpect(status().isNoContent());
        mvc.perform(post(USERS + "/{id}/enable", id).with(as(Role.ADMIN)).with(csrf().asHeader()))
                .andExpect(status().isNoContent());
        var entries = jdbc.queryForList("SELECT actor_user_id, action FROM capstone.audit_logs WHERE target = ? ORDER BY id",
                "user:" + id);
        assertEquals(List.of(
                java.util.Map.of("actor_user_id", ids.get(Role.ADMIN), "action", "USER_UPDATE"),
                java.util.Map.of("actor_user_id", ids.get(Role.SUPER_ADMIN), "action", "USER_DISABLE"),
                java.util.Map.of("actor_user_id", ids.get(Role.ADMIN), "action", "USER_ENABLE")), entries);
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void auditWriteFailureRollsBackProfileAndSessionRevocation() throws Exception {
        long id = ids.get(Role.STUDENT);
        jdbc.execute("ALTER TABLE capstone.audit_logs ADD CONSTRAINT test_reject_student_audit "
                + "CHECK (target <> 'user:" + id + "')");
        try {
            mvc.perform(update(id, "{\"name\":\"updated\"}")).andExpect(status().isInternalServerError());
            mvc.perform(post(USERS + "/{id}/disable", id).with(as(Role.ADMIN)).with(csrf().asHeader()))
                    .andExpect(status().isInternalServerError());
            assertEquals(true, jdbc.queryForObject("SELECT name = 'STUDENT' AND disabled_at IS NULL AND session_version = 0 "
                    + "FROM public.users WHERE id = ?", Boolean.class, id));
        } finally {
            jdbc.execute("ALTER TABLE capstone.audit_logs DROP CONSTRAINT test_reject_student_audit");
            for (long fixture : ids.values()) jdbc.update("DELETE FROM public.users WHERE id = ?", fixture);
        }
    }

    private MockHttpServletRequestBuilder update(long id, String body) {
        return patch(USERS + "/{id}", id).contentType("application/json").content(body)
                .with(as(Role.ADMIN)).with(csrf().asHeader());
    }

    private RequestPostProcessor as(Role role) {
        return authentication(UsernamePasswordAuthenticationToken.authenticated(new CurrentUser(ids.get(role), role), null, List.of()));
    }

    private boolean disabled(long id) {
        return jdbc.queryForObject("SELECT disabled_at IS NOT NULL FROM public.users WHERE id = ?", Boolean.class, id);
    }

    private MockHttpServletRequestBuilder rename(long id) {
        return patch(USERS + "/{id}", id).contentType("application/json").content("{\"name\":\"updated\"}");
    }

    private List<MockHttpServletRequestBuilder> requests(long id) {
        return List.of(get(USERS), rename(id), post(USERS + "/{id}/disable", id), post(USERS + "/{id}/enable", id));
    }
}
