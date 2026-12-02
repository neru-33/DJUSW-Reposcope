package com.djusw.api.security;

import com.djusw.api.error.ApiException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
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
class StudentAccountService {
    record Student(long id, String name, String student_id, String department, String login,
                   String role, boolean disabled, Instant registered_at) {}
    record Page(List<Student> items, int page, int size, long total) {}

    private static final String STUDENTS = " WHERE role IN ('STUDENT', 'GUEST')";
    private static final String COLUMNS = "id, name, student_id, department, login, role, "
            + "disabled_at IS NOT NULL AS disabled, registered_at";
    private final JdbcTemplate jdbc;
    private final String table;
    private final String auditLogs;

    StudentAccountService(JdbcTemplate jdbc, @Value("${app.ingest-schema}") String schema,
                          @Value("${spring.flyway.default-schema}") String apiSchema) {
        if (schema.isBlank()) schema = "public";
        if (!schema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}")) throw new IllegalArgumentException("Invalid INGEST_SCHEMA");
        if (!apiSchema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}")) throw new IllegalArgumentException("Invalid API schema");
        this.auditLogs = "\"" + apiSchema + "\".audit_logs";
        this.jdbc = jdbc;
        this.table = "\"" + schema + "\".users";
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(int page, int size) {
        if (page < 1 || size < 1 || size > 50)
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", "page와 size를 확인하세요.");
        String from = " FROM " + table + STUDENTS;
        long total = jdbc.queryForObject("SELECT count(*)" + from, Long.class);
        var items = jdbc.query("SELECT " + COLUMNS + from + " ORDER BY id DESC LIMIT ? OFFSET ?",
                StudentAccountService::readStudent, size, (page - 1L) * size);
        return new Page(items, page, size, total);
    }

    @Transactional
    public Student update(long actor, long id, Map<String, JsonNode> body) {
        if (body.isEmpty() || !Set.of("name", "student_id").containsAll(body.keySet())) throw invalid();
        String name = optionalText(body, "name");
        String studentId = optionalText(body, "student_id");
        if (studentId != null && !studentId.matches("[0-9]{8}")) throw invalid();
        List<Student> rows;
        try {
            rows = jdbc.query("UPDATE " + table + " SET name = COALESCE(?, name), student_id = COALESCE(?, student_id)"
                            + STUDENTS + " AND id = ? RETURNING " + COLUMNS,
                    StudentAccountService::readStudent, name == null ? null : name.strip(), studentId, id);
        } catch (DuplicateKeyException ex) {
            throw new ApiException(HttpStatus.CONFLICT, "duplicate_student_id", "이미 등록된 학번입니다.");
        }
        if (rows.isEmpty()) throw notFound();
        audit(actor, "USER_UPDATE", id);
        return rows.getFirst();
    }

    @Transactional
    public void setDisabled(long actor, long id, boolean disabled) {
        int changed = jdbc.update("UPDATE " + table
                + " SET disabled_at = CASE WHEN ? THEN COALESCE(disabled_at, now()) ELSE NULL END,"
                + " session_version = session_version + CASE WHEN ? AND disabled_at IS NULL THEN 1 ELSE 0 END"
                + STUDENTS + " AND id = ?", disabled, disabled, id);
        if (changed == 0) throw notFound();
        audit(actor, disabled ? "USER_DISABLE" : "USER_ENABLE", id);
    }

    private void audit(long actor, String action, long id) {
        jdbc.update("INSERT INTO " + auditLogs + " (actor_user_id, action, target) VALUES (?, ?, ?)",
                actor, action, "user:" + id);
    }

    private static Student readStudent(ResultSet rs, int row) throws SQLException {
        var registered = rs.getTimestamp("registered_at");
        return new Student(rs.getLong("id"), rs.getString("name"), rs.getString("student_id"),
                rs.getString("department"), rs.getString("login"), rs.getString("role"),
                rs.getBoolean("disabled"), registered == null ? null : registered.toInstant());
    }

    private static String optionalText(Map<String, JsonNode> body, String key) {
        if (!body.containsKey(key)) return null;
        var node = body.get(key);
        if (node == null || !node.isString() || node.asString().isBlank() || node.asString().indexOf('\0') >= 0)
            throw invalid();
        return node.asString();
    }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", "이름과 학번을 확인하세요.");
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "학생 계정을 찾을 수 없습니다.");
    }
}
