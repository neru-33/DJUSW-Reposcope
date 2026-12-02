-- 기존 학번을 확인한 뒤 적용한다. 8자리가 아닌 데이터가 있으면 제약 추가가 실패한다.
ALTER TABLE users DROP CONSTRAINT users_student_id_format_check;
ALTER TABLE users ADD CONSTRAINT users_student_id_format_check
    CHECK (student_id ~ '^[0-9]{8}$');
