package com.djusw.api.security;

import com.djusw.api.support.DatabaseTest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.bouncycastle.util.encoders.Base32;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DatabaseTest
class OperatorAccountTests {
    private static final String OPERATORS = "/api/admin/operators";

    @Autowired WebApplicationContext context;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired OperatorPasswords passwords;
    @Autowired OperatorOtpCrypto otpCrypto;
    @Autowired OperatorLoginService operatorLogin;
    @Autowired OperatorSessionService operatorSessions;
    @MockitoBean Clock operatorClock;

    private MockMvc mvc;
    private Account root;
    private Access admin;

    @DynamicPropertySource
    static void otpKey(DynamicPropertyRegistry registry) {
        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        String encoded = Base64.getEncoder().encodeToString(key);
        registry.add("app.operator.otp-key", () -> encoded);
    }

    @BeforeEach
    void setUp() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        when(operatorClock.instant()).thenAnswer(invocation -> Instant.now());
        // created_by가 다른 운영자를 가리키므로 계정 정보를 먼저 지운다.
        jdbc.update("DELETE FROM public.operator_credentials");
        jdbc.update("DELETE FROM public.users");
        jdbc.update("DELETE FROM public.login_attempts");
        jdbc.update("DELETE FROM capstone.audit_logs");
        root = configuredOperator(CurrentUser.Role.SUPER_ADMIN);
        admin = access(root.id(), CurrentUser.Role.SUPER_ADMIN);
    }

    @Test
    void allEndpointsRequireSuperAdminAndMutationsRequireCsrf() throws Exception {
        mvc.perform(get(OPERATORS)).andExpect(status().isUnauthorized());
        long student = jdbc.queryForObject("INSERT INTO public.users (github_id, login, role) "
                + "VALUES (700001, 'student-test', 'STUDENT') RETURNING id", Long.class);
        for (Access denied : List.of(access(configuredOperator(CurrentUser.Role.ADMIN).id(), CurrentUser.Role.ADMIN),
                access(configuredOperator(CurrentUser.Role.PROFESSOR).id(), CurrentUser.Role.PROFESSOR),
                access(student, CurrentUser.Role.STUDENT))) {
            forbidden(mvc.perform(get(OPERATORS).session(denied.session())));
            forbidden(issue(denied, username(), "ADMIN"));
            forbidden(update(denied, root.id(), Map.of("name", "운영 담당")));
            forbidden(reset(denied, root.id(), "reset-password"));
            forbidden(reset(denied, root.id(), "reset-otp"));
        }
        mvc.perform(post(OPERATORS + "/{id}/reset-otp", root.id()).session(admin.session()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.error").value("csrf"));
    }

    @Test
    void issuesOnlyAdminOrProfessorAndRejectsCaseInsensitiveDuplicates() throws Exception {
        for (String role : List.of("SUPER_ADMIN", "STUDENT", "GUEST", "UNKNOWN")) {
            issue(admin, username(), role).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value("invalid_request"));
        }
        String login = username();
        issue(admin, " " + login.toUpperCase(Locale.ROOT) + " ", "PROFESSOR")
                .andExpect(status().isCreated()).andExpect(jsonPath("$.username").value(login));
        issue(admin, login, "ADMIN").andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("duplicate_operator_username"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM public.users "
                + "WHERE login = ? AND github_id IS NULL AND role = 'PROFESSOR'", Integer.class, login));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM public.users WHERE login = ?", Integer.class, login));
    }

    @Test
    void issueReturnsTemporaryPasswordOnceAndLoginExpiresAt72Hours() throws Exception {
        String username = username();
        JsonNode issued = json(issue(admin, username, "ADMIN").andExpect(status().isCreated())
                .andExpect(header().string("Cache-Control", "no-store")).andReturn());
        long id = issued.get("id").asLong();
        String temporary = issued.get("temp_password").asString();
        Instant expiresAt = Instant.parse(issued.get("temp_password_expires_at").asString());
        String hash = jdbc.queryForObject("SELECT password_hash FROM public.operator_credentials WHERE user_id = ?", String.class, id);
        assertTrue(hash.startsWith("scrypt$") && passwords.matches(temporary, hash));
        assertEquals(expiresAt, credentialTime(id, "temp_password_expires_at"));
        assertEquals(credentialTime(id, "created_at").plus(Duration.ofHours(72)), expiresAt);
        assertEquals(root.id(), jdbc.queryForObject("SELECT created_by FROM public.operator_credentials WHERE user_id = ?", Long.class, id));
        assertAudited(id, "OPERATOR_ISSUE");

        mvc.perform(get(OPERATORS).session(admin.session()).param("page", "2").param("size", "1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.page").value(2)).andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.total").value(2)).andExpect(jsonPath("$.items[0].id").value(id))
                .andExpect(jsonPath("$.items[0].username").value(username)).andExpect(jsonPath("$.items[0].name").value("담당자"))
                .andExpect(jsonPath("$.items[0].role").value("ADMIN")).andExpect(jsonPath("$.items[0].stage").value("PASSWORD_CHANGE"))
                .andExpect(jsonPath("$.items[0].status").value("ENABLED")).andExpect(jsonPath("$.items[0].temp_password").doesNotExist())
                .andExpect(jsonPath("$.items[0].password_hash").doesNotExist());

        when(operatorClock.instant()).thenReturn(expiresAt.minus(1, ChronoUnit.MICROS));
        login(username, temporary).andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("PASSWORD_CHANGE"));
        when(operatorClock.instant()).thenReturn(expiresAt);
        login(username, temporary).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("temp_password_expired"));
        jdbc.update("UPDATE public.operator_credentials SET temp_password_expires_at = now() - interval '1 second' WHERE user_id = ?", id);
        mvc.perform(get(OPERATORS).session(admin.session())).andExpect(jsonPath("$.items[1].status").value("EXPIRED"));
    }

    @Test
    void firstPasswordChangeRequiresNewUsername() throws Exception {
        Account issued = issuedAccount(username());
        Access pending = pending(login(issued.username(), issued.password()), "PASSWORD_CHANGE");
        String permanent = passwords.generateTemporaryPassword();
        changePassword(pending, Map.of("current_password", issued.password(), "new_password", permanent))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_request"));
        String newUsername = username();
        changePassword(pending, Map.of("current_password", issued.password(), "new_password", permanent,
                        "new_username", newUsername.toUpperCase(Locale.ROOT)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP_SETUP"));
        assertUsername(issued.id(), newUsername);
        login(issued.username(), permanent).andExpect(status().isUnauthorized());
        login(newUsername, permanent).andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP_SETUP"));
    }

    @Test
    void passwordResetRevokesSessionsAndKeepsExistingUsernameAndOtp() throws Exception {
        Account target = configuredOperator(CurrentUser.Role.ADMIN);
        Access active = access(target.id(), CurrentUser.Role.ADMIN);
        JsonNode reset = json(reset(admin, target.id(), "reset-password").andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andReturn());
        assertEquals(target.id(), reset.get("id").asLong());
        assertEquals(target.username(), reset.get("username").asString());
        String temporary = reset.get("temp_password").asString();
        String hash = jdbc.queryForObject("SELECT password_hash FROM public.operator_credentials WHERE user_id = ?", String.class, target.id());
        assertTrue(passwords.matches(temporary, hash));
        assertEquals(credentialTime(target.id(), "password_changed_at").plus(Duration.ofHours(72)),
                Instant.parse(reset.get("temp_password_expires_at").asString()));
        assertRevoked(target.id(), active);
        assertAudited(target.id(), "OPERATOR_PASSWORD_RESET");
        login(target.username(), target.password()).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("invalid_credentials"));

        Access pending = pending(login(target.username(), temporary), "PASSWORD_CHANGE");
        String permanent = passwords.generateTemporaryPassword();
        changePassword(pending, Map.of("current_password", temporary, "new_password", permanent))
                .andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP"));
        assertUsername(target.id(), target.username());
        login(target.username(), permanent).andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP"));
    }

    @Test
    void reissuedPasswordAllowsChangingUsernameAfterValidation() throws Exception {
        Account target = issuedAccount(username());
        Access initial = pending(login(target.username(), target.password()), "PASSWORD_CHANGE");
        JsonNode reset = json(reset(admin, target.id(), "reset-password").andExpect(status().isOk()).andReturn());
        mvc.perform(get("/auth/admin/state").session(initial.session())).andExpect(status().isUnauthorized());
        String temporary = reset.get("temp_password").asString();
        Access pending = pending(login(target.username(), temporary), "PASSWORD_CHANGE");
        String permanent = passwords.generateTemporaryPassword();
        for (String invalid : List.of("a".repeat(256), target.username().toUpperCase(Locale.ROOT),
                root.username().toUpperCase(Locale.ROOT))) {
            changePassword(pending, Map.of("current_password", temporary, "new_password", permanent, "new_username", invalid))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_request"));
        }
        assertUsername(target.id(), target.username());

        String newUsername = username();
        changePassword(pending, Map.of("current_password", temporary, "new_password", permanent,
                        "new_username", " " + newUsername.toUpperCase(Locale.ROOT) + " "))
                .andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP_SETUP"));
        assertUsername(target.id(), newUsername);
        login(target.username(), permanent).andExpect(status().isUnauthorized());
        login(newUsername, permanent).andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP_SETUP"));
    }

    @Test
    void otpResetClearsRegistrationAndRevokesActiveAndPendingSessions() throws Exception {
        Account target = configuredOperator(CurrentUser.Role.ADMIN);
        Access active = access(target.id(), CurrentUser.Role.ADMIN);
        Access pending = pending(login(target.username(), target.password()), "OTP");
        var staleLogin = operatorLogin.login(target.username(), target.password(), "127.0.0.1");
        reset(admin, target.id(), "reset-otp").andExpect(status().isNoContent());
        assertTrue(jdbc.queryForObject("SELECT totp_secret IS NULL AND totp_enabled_at IS NULL AND totp_last_step IS NULL "
                + "FROM public.operator_credentials WHERE user_id = ?", Boolean.class, target.id()));
        assertRevoked(target.id(), active);
        mvc.perform(get("/auth/admin/state").session(pending.session())).andExpect(status().isUnauthorized());
        assertFalse(operatorSessions.register(staleLogin, UUID.randomUUID().toString(), Instant.now().plusSeconds(300), "127.0.0.1"));
        assertAudited(target.id(), "OPERATOR_OTP_RESET");
        Access setup = pending(login(target.username(), target.password()), "OTP_SETUP");
        mvc.perform(get("/auth/admin/otp/setup").session(setup.session()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.secret").isNotEmpty());
    }

    @Test
    void roleChangeAndDisableRevokeSessionsAndEnablePermitsNewLogin() throws Exception {
        Account target = configuredOperator(CurrentUser.Role.ADMIN);
        Access original = access(target.id(), CurrentUser.Role.ADMIN);
        Access pending = pending(login(target.username(), target.password()), "OTP");
        update(admin, target.id(), Map.of("name", "새 담당자")).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("새 담당자")).andExpect(jsonPath("$.stage").value("ACTIVE"))
                .andExpect(jsonPath("$.temp_password").doesNotExist());
        mvc.perform(get("/api/me").session(original.session())).andExpect(status().isOk());
        update(admin, target.id(), Map.of("role", "PROFESSOR")).andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("PROFESSOR"));
        assertRevoked(target.id(), original);
        mvc.perform(get("/auth/admin/state").session(pending.session())).andExpect(status().isUnauthorized());

        Access afterChange = access(target.id(), CurrentUser.Role.PROFESSOR);
        Access beforeDisable = access(target.id(), CurrentUser.Role.PROFESSOR);
        update(admin, target.id(), Map.of("disabled", true)).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DISABLED"));
        assertNotNull(credentialTime(target.id(), "disabled_at"));
        assertRevoked(target.id(), afterChange);
        login(target.username(), target.password()).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("invalid_credentials"));
        update(admin, target.id(), Map.of("disabled", false)).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ENABLED"));
        assertNull(credentialTime(target.id(), "disabled_at"));
        mvc.perform(get("/api/me").session(beforeDisable.session())).andExpect(status().isUnauthorized());
        login(target.username(), target.password()).andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("OTP"));
        assertAudited(target.id(), "OPERATOR_UPDATE");
    }

    @Test
    void cannotDisableOrDemoteSelfOrLastActiveSuperAdmin() throws Exception {
        Account other = configuredOperator(CurrentUser.Role.ADMIN);
        update(admin, other.id(), Map.of("role", "SUPER_ADMIN")).andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("SUPER_ADMIN"));
        for (Map<String, ?> changes : List.of(Map.of("disabled", true), Map.of("role", "ADMIN"))) {
            update(admin, root.id(), changes).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("self_operator_change"));
        }
        update(admin, other.id(), Map.of("disabled", true)).andExpect(status().isOk());
        Account expired = configuredOperator(CurrentUser.Role.SUPER_ADMIN);
        jdbc.update("UPDATE public.operator_credentials SET expires_at = now() - interval '1 second' WHERE user_id = ?", expired.id());
        for (Map<String, ?> changes : List.of(Map.of("disabled", true), Map.of("role", "PROFESSOR"))) {
            update(admin, root.id(), changes).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value("last_super_admin"));
        }
        assertNull(credentialTime(root.id(), "disabled_at"));
        mvc.perform(get("/api/me").session(admin.session())).andExpect(status().isOk())
                .andExpect(jsonPath("$.user.role").value("SUPER_ADMIN"));
    }

    @Test
    void rejectsInvalidPatchAndUnknownAccounts() throws Exception {
        for (Map<String, String> changes : List.of(Map.<String, String>of(), Map.of("disabled", "false"), Map.of("role", "STUDENT"),
                Map.of("username", username()), Map.of("name", " "))) {
            update(admin, root.id(), changes).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value("invalid_request"));
        }
        mvc.perform(get(OPERATORS).session(admin.session()).param("size", "51")).andExpect(status().isBadRequest());
        update(admin, Long.MAX_VALUE, Map.of("name", "담당자")).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("not_found"));
        reset(admin, Long.MAX_VALUE, "reset-password").andExpect(status().isNotFound());
        reset(admin, Long.MAX_VALUE, "reset-otp").andExpect(status().isNotFound());
    }

    private Account configuredOperator(CurrentUser.Role role) {
        String username = username();
        String password = passwords.generateTemporaryPassword();
        long id = jdbc.queryForObject("INSERT INTO public.users (login, role) VALUES (?, ?) RETURNING id",
                Long.class, username, role.name());
        byte[] key = new byte[20];
        new SecureRandom().nextBytes(key);
        jdbc.update("INSERT INTO public.operator_credentials (user_id, username, password_hash, must_change_password, "
                        + "password_changed_at, totp_enabled_at, totp_secret, totp_last_step) "
                        + "VALUES (?, ?, ?, false, now(), now(), ?, ?)",
                id, username, passwords.hash(password), otpCrypto.encrypt(id, Base32.toBase32String(key)), Instant.now().getEpochSecond() / 30);
        return new Account(id, username, password);
    }

    private Access access(long id, CurrentUser.Role role) throws Exception {
        var session = new MockHttpSession();
        var security = SecurityContextHolder.createEmptyContext();
        security.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(new CurrentUser(id, role), null, List.of()));
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, security);
        var expiresAt = Instant.now().plus(Duration.ofHours(8));
        if (role == CurrentUser.Role.STUDENT) {
            session.setAttribute(GithubSession.EXPIRES_AT, expiresAt);
        } else {
            session.setAttribute(OperatorLoginController.PENDING, new OperatorLoginController.Pending(id, "ACTIVE", expiresAt));
            jdbc.update("INSERT INTO public.operator_sessions (id_hash, user_id, stage, expires_at) VALUES (?, ?, 'ACTIVE', ?)",
                    OperatorSessionService.hash(session.getId()), id, Timestamp.from(expiresAt));
        }
        JsonNode me = json(mvc.perform(get("/api/me").session(session)).andExpect(status().isOk()).andReturn());
        return new Access(session, me.get("csrf_token").asString());
    }

    private Account issuedAccount(String username) throws Exception {
        JsonNode issued = json(issue(admin, username, "ADMIN").andExpect(status().isCreated()).andReturn());
        return new Account(issued.get("id").asLong(), username, issued.get("temp_password").asString());
    }

    private ResultActions issue(Access actor, String username, String role) throws Exception {
        return mvc.perform(post(OPERATORS).session(actor.session()).header("X-CSRF-Token", actor.csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of("username", username, "role", role, "name", "담당자"))));
    }

    private ResultActions update(Access actor, long id, Map<String, ?> changes) throws Exception {
        return mvc.perform(patch(OPERATORS + "/{id}", id).session(actor.session()).header("X-CSRF-Token", actor.csrf())
                .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(changes)));
    }

    private ResultActions reset(Access actor, long id, String action) throws Exception {
        return mvc.perform(post(OPERATORS + "/{id}/" + action, id).session(actor.session()).header("X-CSRF-Token", actor.csrf()));
    }

    private ResultActions login(String username, String password) throws Exception {
        return mvc.perform(post("/auth/admin/login").contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(new OperatorLoginController.LoginRequest(username, password))));
    }

    private ResultActions changePassword(Access pending, Map<String, String> body) throws Exception {
        return mvc.perform(post("/auth/admin/password").session(pending.session()).header("X-CSRF-Token", pending.csrf())
                .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body)));
    }

    private Access pending(ResultActions login, String stage) throws Exception {
        var response = login.andExpect(status().isOk()).andExpect(jsonPath("$.stage").value(stage)).andReturn();
        return new Access((MockHttpSession) response.getRequest().getSession(false), json(response).get("csrf_token").asString());
    }

    private JsonNode json(MvcResult result) throws Exception {
        return mapper.readTree(result.getResponse().getContentAsByteArray());
    }

    private Instant credentialTime(long id, String column) {
        Timestamp stored = jdbc.queryForObject("SELECT " + column + " FROM public.operator_credentials WHERE user_id = ?",
                Timestamp.class, id);
        return stored == null ? null : stored.toInstant();
    }

    private void assertRevoked(long id, Access access) throws Exception {
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM public.operator_sessions WHERE user_id = ?", Integer.class, id));
        mvc.perform(get("/api/me").session(access.session())).andExpect(status().isUnauthorized());
    }

    private void assertUsername(long id, String username) {
        assertEquals(username, jdbc.queryForObject("SELECT username FROM public.operator_credentials WHERE user_id = ?", String.class, id));
        assertEquals(username, jdbc.queryForObject("SELECT login FROM public.users WHERE id = ?", String.class, id));
    }

    private void assertAudited(long id, String action) {
        assertTrue(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM capstone.audit_logs "
                + "WHERE actor_user_id = ? AND action = ? AND target = ? AND at IS NOT NULL)",
                Boolean.class, root.id(), action, "operator:" + id));
    }

    private static void forbidden(ResultActions response) throws Exception {
        response.andExpect(status().isForbidden()).andExpect(jsonPath("$.error").value("forbidden"));
    }

    private static String username() {
        return "operator-" + UUID.randomUUID();
    }

    private record Access(MockHttpSession session, String csrf) {
        @Override public String toString() { return "Access[redacted]"; }
    }
    private record Account(long id, String username, String password) {
        @Override public String toString() { return "Account[id=" + id + ", password=redacted]"; }
    }
}
