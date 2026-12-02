package com.djusw.api.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class OperatorSessionService {
    private final JdbcTemplate jdbc;
    private final String credentials, sessions, users;

    OperatorSessionService(JdbcTemplate jdbc, @Value("${app.ingest-schema}") String schema) {
        if (!schema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}")) throw new IllegalArgumentException("Invalid INGEST_SCHEMA");
        this.jdbc = jdbc;
        this.credentials = "\"" + schema + "\".operator_credentials";
        this.sessions = "\"" + schema + "\".operator_sessions";
        this.users = "\"" + schema + "\".users";
    }

    @Transactional
    public boolean register(OperatorLoginService.Result result, String sessionId, Instant expiresAt, String ip) {
        // 로그인 검증 후 계정 상태가 바뀌어도 이전 정보로 세션을 만들 수 없다.
        var hashes = jdbc.query("SELECT c.password_hash FROM " + credentials + " c JOIN " + users + " u ON u.id = c.user_id "
                        + "WHERE c.user_id = ? AND c.disabled_at IS NULL AND u.disabled_at IS NULL "
                        + "AND (c.expires_at IS NULL OR c.expires_at > now()) AND u.role IN ('SUPER_ADMIN', 'ADMIN', 'PROFESSOR') "
                        + "AND (CASE WHEN c.must_change_password THEN 'PASSWORD_CHANGE' "
                        + "WHEN c.totp_enabled_at IS NULL THEN 'OTP_SETUP' ELSE 'OTP' END) = ? FOR UPDATE OF c",
                (rs, row) -> rs.getString(1), result.userId(), result.stage());
        if (hashes.isEmpty() || !hashes.getFirst().equals(result.passwordHash())) return false;
        jdbc.update("INSERT INTO " + sessions + " (id_hash, user_id, stage, expires_at, ip) VALUES (?, ?, ?, ?, ?)",
                hash(sessionId), result.userId(), result.stage(), java.sql.Timestamp.from(expiresAt), ip);
        return true;
    }

    public boolean valid(String sessionId, OperatorLoginController.Pending pending, CurrentUser currentUser) {
        boolean active = "ACTIVE".equals(pending.stage());
        if (active && (currentUser == null || currentUser.id() != pending.userId())) return false;
        if (!active && currentUser != null) return false;
        return jdbc.update("UPDATE " + sessions + " s SET last_seen_at = now() FROM " + credentials + " c, " + users + " u "
                        + "WHERE s.id_hash = ? AND s.user_id = ? AND s.stage = ? AND s.expires_at > now() "
                        + "AND s.last_seen_at > now() - interval '30 minutes' AND c.user_id = s.user_id AND u.id = s.user_id "
                        + "AND c.disabled_at IS NULL AND u.disabled_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > now()) "
                        + "AND u.role IN ('SUPER_ADMIN', 'ADMIN', 'PROFESSOR') AND (? = false OR u.role = ?)",
                hash(sessionId), pending.userId(), pending.stage(), active, active ? currentUser.role().name() : "") == 1;
    }

    public void remove(String sessionId) {
        jdbc.update("DELETE FROM " + sessions + " WHERE id_hash = ?", hash(sessionId));
    }

    void revokeAll(long userId) {
        jdbc.update("DELETE FROM " + sessions + " WHERE user_id = ?", userId);
    }

    public boolean rotateActive(String oldId, String newId, long userId) {
        return jdbc.update("UPDATE " + sessions + " SET id_hash = ? WHERE id_hash = ? AND user_id = ? "
                        + "AND stage = 'ACTIVE' AND expires_at > now() AND last_seen_at > now() - interval '30 minutes'",
                hash(newId), hash(oldId), userId) == 1;
    }

    static String hash(String sessionId) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(sessionId.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
