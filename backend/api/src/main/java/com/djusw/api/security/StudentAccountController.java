package com.djusw.api.security;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/admin/users")
class StudentAccountController {
    private final CurrentUserService users;
    private final StudentAccountService accounts;

    StudentAccountController(CurrentUserService users, StudentAccountService accounts) {
        this.users = users;
        this.accounts = accounts;
    }

    @GetMapping
    StudentAccountService.Page list(@RequestParam(defaultValue = "1") int page,
                                    @RequestParam(defaultValue = "50") int size) {
        requireAdmin();
        return accounts.list(page, size);
    }

    @PatchMapping("/{id}")
    StudentAccountService.Student update(@PathVariable long id, @RequestBody Map<String, JsonNode> body) {
        return accounts.update(requireAdmin(), id, body);
    }

    @PostMapping("/{id}/disable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void disable(@PathVariable long id) {
        accounts.setDisabled(requireAdmin(), id, true);
    }

    @PostMapping("/{id}/enable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void enable(@PathVariable long id) {
        accounts.setDisabled(requireAdmin(), id, false);
    }

    private long requireAdmin() {
        return users.requireRole(CurrentUser.Role.SUPER_ADMIN, CurrentUser.Role.ADMIN).id();
    }
}
