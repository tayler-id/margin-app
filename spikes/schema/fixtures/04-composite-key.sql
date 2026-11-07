-- statements: 1, in the subset: 1
CREATE TABLE enrollment (
  student_id bigint,
  course_id bigint,
  PRIMARY KEY (student_id, course_id),
  FOREIGN KEY (student_id, course_id) REFERENCES roster (student_id, course_id) MATCH FULL
);
