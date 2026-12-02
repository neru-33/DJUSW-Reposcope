package com.djusw.api.security;

import com.djusw.api.error.ApiException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
class OperatorAccountService {
    record Operator(long id, String username, String name, String role, String stage, String status) {}
    record Page(List<Operator> items, int page, int size, long total) {}
    record TemporaryPassword(long id, String username, String temp_password, Instant temp_password_expires_at) {
        @Override public String toString() { return "TemporaryPassword[id=" + id + ", temp_password=redacted]"; }
    }

    private static final Set<String> ISSUE_FIELDS = Set.of("username", "name", "role");
    private static final Set<String> UPDATE_FIELDS = Set.of("role", "name", "disabled");
    private static final String DISABLED = "(c.disabled_at IS NOT NULL OR u.disabled_at IS NOT NULL)";
    private static final String EXPIRED = """
            ((c.expires_at IS NOT NULL AND c.expires_at <= now())
             OR (c.must_change_password AND (c.temp_password_expires_at IS NULL OR c.temp_password_expires_at <= now())))
            """;
    private static final String COLUMNS = """
            SELECT u.id, c.username, u.name, u.role,
                   CASE WHEN c.must_change_password THEN 'PASSWORD_CHANGE'
                        WHEN c.totp_enabled_at IS NULL THEN 'OTP_SETUP' ELSE 'ACTIVE' END AS stage,
                   CASE WHEN %s THEN 'DISABLED' WHEN %s THEN 'EXPIRED' ELSE 'ENABLED' END AS status
            """.formatted(DISABLED, EXPIRED);
    private final JdbcTemplate jdbc;
    private final OperatorPasswords passwords;
    private final OperatorSessionService sessions;
    private final String users, credentials, auditLogs, operators;

    OperatorAccountService(JdbcTemplate jdbc, OperatorPasswords passwords, OperatorSessionService sessions,
                           @Value("${app.ingest-schema}") String ingestSchema,
                           @Value("${spring.flyway.default-schema:capstone}") String apiSchema) {
        if (!ingestSchema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}") || !apiSchema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}"))
            throw new IllegalArgumentException("Invalid database schema");
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.sessions = sessions;
        users = "\"" + ingestSchema + "\".users";
        credentials = "\"" + ingestSchema + "\".operator_credentials";
        auditLogs = "\"" + apiSchema + "\".audit_logs";
        operators = " FROM " + credentials + " c JOIN " + users + " u ON u.id = c.user_id "
                + "WHERE u.role IN ('SUPER_ADMIN', 'ADMIN', 'PROFESSOR')";
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(int page, int size) {
        if (page < 1 || size < 1 || size > 50) throw invalid("page와 size를 확인하세요.");
        long total = jdbc.queryForObject("SELECT count(*)" + operators, Long.class);
        var items = jdbc.query(COLUMNS + operators + " ORDER BY u.id LIMIT ? OFFSET ?",
                OperatorAccountService::readOperator, size, (page - 1L) * size);
        return new Page(items, page, size, total);
    }

    @Transactional
    public TemporaryPassword issue(long actor, Map<String, JsonNode> body) {
        if (!body.keySet().equals(ISSUE_FIELDS)) throw invalid("username, name, role을 확인하세요.");
        String username = text(body, "username", 255).toLowerCase(Locale.ROOT);
        if (username.length() > 255) throw invalid("username 값을 확인하세요.");
        String name = text(body, "name", 100);
        String role = role(body, false);
        String password = passwords.generateTemporaryPassword();
        String hash = passwords.hash(password);
        long id = jdbc.queryForObject("INSERT INTO " + users + " (github_id, login, name, role) VALUES (NULL, ?, ?, ?) RETURNING id",
                Long.class, username, name, role);
        Timestamp expiresAt;
        try {
            expiresAt = jdbc.queryForObject("INSERT INTO " + credentials + " (user_id, username, password_hash, "
                            + "must_change_password, temp_password_expires_at, created_by) "
                            + "VALUES (?, ?, ?, true, now() + interval '72 hours', ?) RETURNING temp_password_expires_at",
                    Timestamp.class, id, username, hash, actor);
        } catch (DuplicateKeyException ex) {
            throw new ApiException(HttpStatus.CONFLICT, "duplicate_operator_username", "이미 사용 중인 운영자 ID입니다.");
        }
        audit(actor, "OPERATOR_ISSUE", id);
        return new TemporaryPassword(id, username, password, expiresAt.toInstant());
    }

    @Transactional
    public Operator update(long actor, long id, Map<String, JsonNode> body) {
        if (body.isEmpty() || !UPDATE_FIELDS.containsAll(body.keySet())) throw invalid("변경할 항목을 확인하세요.");
        String name = body.containsKey("name") ? text(body, "name", 100) : null;
        String role = body.containsKey("role") ? role(body, true) : null;
        JsonNode disabled = body.get("disabled");
        if (body.containsKey("disabled") && (disabled == null || !disabled.isBoolean()))
            throw invalid("disabled 값을 확인하세요.");

        // 직위와 비활성화 변경을 직렬화해 여러 요청이 각자 다른 최고 관리자를 동시에 해제할 수 없게 한다.
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?, 0)) IS NULL",
                Boolean.class, credentials + ":management");
        Operator current = requireOperator(id, true);
        boolean roleChanged = role != null && !role.equals(current.role());
        boolean disabling = disabled != null && disabled.asBoolean();
        if (roleChanged || disabling) {
            if ("SUPER_ADMIN".equals(current.role()) && "ENABLED".equals(current.status())
                    && activeSuperAdmins() == 1)
                throw new ApiException(HttpStatus.CONFLICT, "last_super_admin", "마지막 활성 최고 관리자를 변경할 수 없습니다.");
            if (actor == id)
                throw new ApiException(HttpStatus.CONFLICT, "self_operator_change", "자신의 직위나 비활성화 상태를 변경할 수 없습니다.");
        }

        if (name != null || roleChanged)
            jdbc.update("UPDATE " + users + " SET name = COALESCE(?, name), role = COALESCE(?, role) WHERE id = ?",
                    name, role, id);
        if (disabled != null)
            jdbc.update("UPDATE " + credentials + " SET disabled_at = CASE WHEN ? THEN COALESCE(disabled_at, now()) "
                    + "ELSE NULL END WHERE user_id = ?", disabling, id);
        if (roleChanged || disabling) sessions.revokeAll(id);
        audit(actor, "OPERATOR_UPDATE", id);
        return requireOperator(id, false);
    }

    @Transactional
    public TemporaryPassword resetPassword(long actor, long id) {
        Operator account = requireOperator(id, true);
        String password = passwords.generateTemporaryPassword();
        Timestamp expiresAt = jdbc.queryForObject("UPDATE " + credentials + " SET password_hash = ?, "
                        + "must_change_password = true, temp_password_expires_at = now() + interval '72 hours', "
                        + "password_changed_at = now() WHERE user_id = ? RETURNING temp_password_expires_at",
                Timestamp.class, passwords.hash(password), id);
        sessions.revokeAll(id);
        audit(actor, "OPERATOR_PASSWORD_RESET", id);
        return new TemporaryPassword(id, account.username(), password, expiresAt.toInstant());
    }

    @Transactional
    public void resetOtp(long actor, long id) {
        requireOperator(id, true);
        jdbc.update("UPDATE " + credentials + " SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL "
                + "WHERE user_id = ?", id);
        sessions.revokeAll(id);
        audit(actor, "OPERATOR_OTP_RESET", id);
    }

    private Operator requireOperator(long id, boolean lock) {
        var match = jdbc.query(COLUMNS + operators + " AND u.id = ?" + (lock ? " FOR UPDATE OF c" : ""),
                OperatorAccountService::readOperator, id);
        if (match.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "운영자 계정을 찾을 수 없습니다.");
        return match.getFirst();
    }

    private long activeSuperAdmins() {
        return jdbc.queryForObject("SELECT count(*)" + operators + " AND u.role = 'SUPER_ADMIN' AND NOT "
                + DISABLED + " AND NOT " + EXPIRED, Long.class);
    }

    private void audit(long actor, String action, long id) {
        jdbc.update("INSERT INTO " + auditLogs + " (actor_user_id, action, target) VALUES (?, ?, ?)",
                actor, action, "operator:" + id);
    }

    private static Operator readOperator(ResultSet rs, int row) throws SQLException {
        return new Operator(rs.getLong("id"), rs.getString("username"), rs.getString("name"), rs.getString("role"),
                rs.getString("stage"), rs.getString("status"));
    }

    private static String role(Map<String, JsonNode> body, boolean allowSuperAdmin) {
        String role = text(body, "role", 20);
        if ("ADMIN".equals(role) || "PROFESSOR".equals(role) || (allowSuperAdmin && "SUPER_ADMIN".equals(role))) return role;
        throw invalid("role 값을 확인하세요.");
    }

    private static String text(Map<String, JsonNode> body, String field, int limit) {
        JsonNode node = body.get(field);
        if (node == null || !node.isString()) throw invalid(field + " 값을 확인하세요.");
        String value = node.asString().strip();
        if (value.isEmpty() || value.length() > limit || value.indexOf('\0') >= 0)
            throw invalid(field + " 값을 확인하세요.");
        return value;
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", message);
    }
}
