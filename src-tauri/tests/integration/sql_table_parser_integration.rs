use sqllumen_lib::mysql::sql_table_parser::{TableReference, extract_tables};

fn unqualified_table(table: &str) -> TableReference {
    TableReference {
        database: None,
        table: table.to_string(),
    }
}

fn qualified_table(database: &str, table: &str) -> TableReference {
    TableReference {
        database: Some(database.to_string()),
        table: table.to_string(),
    }
}

#[test]
fn simple_select() {
    let result = extract_tables("SELECT * FROM users");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn schema_qualified() {
    let result = extract_tables("SELECT * FROM mydb.users");
    assert_eq!(result, vec![qualified_table("mydb", "users")]);
}

#[test]
fn backtick_quoted() {
    let result = extract_tables("SELECT * FROM `users`");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn backtick_schema_qualified() {
    let result = extract_tables("SELECT * FROM `mydb`.`users`");
    assert_eq!(result, vec![qualified_table("mydb", "users")]);
}

#[test]
fn with_alias() {
    let result = extract_tables("SELECT * FROM users u");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn with_as_alias() {
    let result = extract_tables("SELECT * FROM users AS u");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn comma_separated_tables() {
    let result = extract_tables("SELECT * FROM users, orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn comma_separated_three_tables() {
    let result = extract_tables("SELECT * FROM users, orders, products");
    assert_eq!(
        result,
        vec![
            unqualified_table("users"),
            unqualified_table("orders"),
            unqualified_table("products")
        ]
    );
}

#[test]
fn inner_join() {
    let result =
        extract_tables("SELECT * FROM users INNER JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn left_join() {
    let result =
        extract_tables("SELECT * FROM users LEFT JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn left_outer_join() {
    let result =
        extract_tables("SELECT * FROM users LEFT OUTER JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn right_join() {
    let result =
        extract_tables("SELECT * FROM users RIGHT JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn cross_join() {
    let result = extract_tables("SELECT * FROM users CROSS JOIN orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn natural_join() {
    let result = extract_tables("SELECT * FROM users NATURAL JOIN orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn straight_join() {
    let result =
        extract_tables("SELECT * FROM users STRAIGHT_JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn multiple_joins() {
    let result = extract_tables("SELECT * FROM a JOIN b ON a.id = b.a_id JOIN c ON b.id = c.b_id");
    assert_eq!(
        result,
        vec![
            unqualified_table("a"),
            unqualified_table("b"),
            unqualified_table("c")
        ]
    );
}

#[test]
fn multiple_different_join_types() {
    let result = extract_tables(
        "SELECT * FROM a \
         INNER JOIN b ON a.id = b.a_id \
         LEFT JOIN c ON b.id = c.b_id \
         RIGHT JOIN d ON c.id = d.c_id",
    );
    assert_eq!(
        result,
        vec![
            unqualified_table("a"),
            unqualified_table("b"),
            unqualified_table("c"),
            unqualified_table("d")
        ]
    );
}

#[test]
fn self_join_deduplication() {
    let result = extract_tables("SELECT * FROM users u1 JOIN users u2 ON u1.manager_id = u2.id");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn schema_qualified_self_join_deduplication() {
    let result =
        extract_tables("SELECT * FROM mydb.users u1 JOIN mydb.users u2 ON u1.manager_id = u2.id");
    assert_eq!(result, vec![qualified_table("mydb", "users")]);
}

#[test]
fn subquery_in_from_skipped() {
    let result = extract_tables(
        "SELECT * FROM (SELECT * FROM inner_t) AS sub JOIN real_table ON sub.id = real_table.id",
    );
    assert_eq!(result, vec![unqualified_table("real_table")]);
}

#[test]
fn subquery_only_returns_empty() {
    let result = extract_tables("SELECT * FROM (SELECT 1) AS sub");
    assert_eq!(result, vec![]);
}

#[test]
fn subquery_in_from_with_comma_list() {
    let result = extract_tables("SELECT * FROM (SELECT * FROM inner_t) AS sub, real_table");
    assert_eq!(result, vec![unqualified_table("real_table")]);
}

#[test]
fn non_select_insert() {
    let result = extract_tables("INSERT INTO users VALUES (1)");
    assert_eq!(result, vec![]);
}

#[test]
fn non_select_update() {
    let result = extract_tables("UPDATE users SET name = 'foo'");
    assert_eq!(result, vec![]);
}

#[test]
fn non_select_delete() {
    let result = extract_tables("DELETE FROM users WHERE id = 1");
    assert_eq!(result, vec![]);
}

#[test]
fn non_select_show() {
    let result = extract_tables("SHOW TABLES");
    assert_eq!(result, vec![]);
}

#[test]
fn non_select_create() {
    let result = extract_tables("CREATE TABLE t (id INT)");
    assert_eq!(result, vec![]);
}

#[test]
fn empty_string() {
    let result = extract_tables("");
    assert_eq!(result, vec![]);
}

#[test]
fn whitespace_only() {
    let result = extract_tables("   \n\t  ");
    assert_eq!(result, vec![]);
}

#[test]
fn comments_stripped() {
    let result = extract_tables("SELECT * FROM /* comment */ users");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn line_comment_stripped() {
    let result = extract_tables("SELECT * -- get all\nFROM users");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn hash_comment_stripped() {
    let result = extract_tables("SELECT * # get all\nFROM users");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn keyword_as_backtick_quoted_table() {
    let result = extract_tables("SELECT * FROM `select`");
    assert_eq!(result, vec![unqualified_table("select")]);
}

#[test]
fn keyword_as_backtick_quoted_with_schema() {
    let result = extract_tables("SELECT * FROM `from`.`where`");
    assert_eq!(result, vec![qualified_table("from", "where")]);
}

#[test]
fn mixed_schema_qualification() {
    let result =
        extract_tables("SELECT * FROM mydb.users JOIN orders ON mydb.users.id = orders.user_id");
    assert_eq!(
        result,
        vec![
            qualified_table("mydb", "users"),
            unqualified_table("orders")
        ]
    );
}

#[test]
fn tables_not_extracted_from_where() {
    let result = extract_tables("SELECT * FROM users WHERE id IN (SELECT user_id FROM orders)");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn tables_not_extracted_from_group_by() {
    let result = extract_tables("SELECT department, COUNT(*) FROM users GROUP BY department");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn tables_not_extracted_from_order_by() {
    let result = extract_tables("SELECT * FROM users ORDER BY name");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn tables_not_extracted_from_having() {
    let result = extract_tables(
        "SELECT department, COUNT(*) FROM users GROUP BY department HAVING COUNT(*) > 5",
    );
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn complex_query_with_all_clauses() {
    let result = extract_tables(
        "SELECT u.name, COUNT(o.id) FROM users u \
         JOIN orders o ON u.id = o.user_id \
         WHERE u.active = 1 \
         GROUP BY u.name \
         HAVING COUNT(o.id) > 0 \
         ORDER BY u.name \
         LIMIT 10",
    );
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn case_preserved() {
    let result = extract_tables("SELECT * FROM USERS");
    assert_eq!(result, vec![unqualified_table("USERS")]);
}

#[test]
fn mixed_case_keywords() {
    let result =
        extract_tables("select * from users Inner Join orders on users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn join_with_schema_qualified_table() {
    let result = extract_tables("SELECT * FROM a JOIN mydb.b ON a.id = mydb.b.a_id");
    assert_eq!(
        result,
        vec![unqualified_table("a"), qualified_table("mydb", "b")]
    );
}

#[test]
fn parenthesized_join_group_skipped_gracefully() {
    let result = extract_tables("SELECT * FROM (users JOIN orders ON users.id = orders.user_id)");
    assert_eq!(result, vec![]);
}

#[test]
fn mixed_backtick_quoting() {
    let result = extract_tables("SELECT * FROM `mydb`.users");
    assert_eq!(result, vec![qualified_table("mydb", "users")]);
}

#[test]
fn mixed_backtick_quoting_reverse() {
    let result = extract_tables("SELECT * FROM mydb.`users`");
    assert_eq!(result, vec![qualified_table("mydb", "users")]);
}

#[test]
fn nested_parentheses_in_join_condition() {
    let result = extract_tables(
        "SELECT * FROM users u \
         JOIN orders o ON (u.id = o.user_id AND (o.amount > 100 OR o.status = 'active'))",
    );
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn table_name_with_underscore() {
    let result = extract_tables("SELECT * FROM user_accounts");
    assert_eq!(result, vec![unqualified_table("user_accounts")]);
}

#[test]
fn table_name_with_numbers() {
    let result = extract_tables("SELECT * FROM table1 JOIN table2 ON table1.id = table2.ref_id");
    assert_eq!(
        result,
        vec![unqualified_table("table1"), unqualified_table("table2")]
    );
}

#[test]
fn semicolon_at_end() {
    let result = extract_tables("SELECT * FROM users;");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn multiple_spaces_and_newlines() {
    let result = extract_tables(
        "SELECT  *  \n  FROM  \n  users  \n  JOIN  \n  orders  ON  users.id  =  orders.user_id",
    );
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn comma_separated_with_aliases() {
    let result = extract_tables("SELECT * FROM users u, orders o, products p");
    assert_eq!(
        result,
        vec![
            unqualified_table("users"),
            unqualified_table("orders"),
            unqualified_table("products")
        ]
    );
}

#[test]
fn comma_separated_with_as_aliases() {
    let result = extract_tables("SELECT * FROM users AS u, orders AS o");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn comma_separated_schema_qualified() {
    let result = extract_tables("SELECT * FROM mydb.users, mydb.orders");
    assert_eq!(
        result,
        vec![
            qualified_table("mydb", "users"),
            qualified_table("mydb", "orders")
        ]
    );
}

#[test]
fn bare_join() {
    let result = extract_tables("SELECT * FROM users JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn natural_left_join() {
    let result = extract_tables("SELECT * FROM users NATURAL LEFT JOIN orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn natural_right_outer_join() {
    let result = extract_tables("SELECT * FROM users NATURAL RIGHT OUTER JOIN orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn string_literal_not_parsed_as_table() {
    let result = extract_tables("SELECT 'FROM fake_table' FROM real_table");
    assert_eq!(result, vec![unqualified_table("real_table")]);
}

#[test]
fn backtick_with_spaces() {
    let result = extract_tables("SELECT * FROM `my table`");
    assert_eq!(result, vec![unqualified_table("my table")]);
}

#[test]
fn backtick_with_dot_in_name() {
    let result = extract_tables("SELECT * FROM `my.table`");
    assert_eq!(result, vec![unqualified_table("my.table")]);
}

#[test]
fn schema_qualified_backtick_with_spaces() {
    let result = extract_tables("SELECT * FROM `my db`.`my table`");
    assert_eq!(result, vec![qualified_table("my db", "my table")]);
}

#[test]
fn dedup_different_schema_same_table() {
    let result =
        extract_tables("SELECT * FROM db1.users JOIN db2.users ON db1.users.id = db2.users.id");
    assert_eq!(
        result,
        vec![
            qualified_table("db1", "users"),
            qualified_table("db2", "users")
        ]
    );
}

#[test]
fn dedup_no_schema_and_schema_not_deduped() {
    let result = extract_tables("SELECT * FROM users JOIN mydb.users ON users.id = mydb.users.id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), qualified_table("mydb", "users")]
    );
}

#[test]
fn for_update_not_parsed() {
    let result = extract_tables("SELECT * FROM users FOR UPDATE");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn lock_in_share_mode_not_parsed() {
    let result = extract_tables("SELECT * FROM users LOCK IN SHARE MODE");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn union_stops_parsing() {
    let result = extract_tables("SELECT * FROM users UNION SELECT * FROM orders");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn select_without_from() {
    let result = extract_tables("SELECT 1 + 2");
    assert_eq!(result, vec![]);
}

#[test]
fn select_dual() {
    let result = extract_tables("SELECT * FROM dual");
    assert_eq!(result, vec![unqualified_table("dual")]);
}

#[test]
fn executable_comment_preserved_select() {
    let result = extract_tables("SELECT /*!50001 * */ FROM users");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn join_with_using() {
    let result = extract_tables("SELECT * FROM users JOIN orders USING (user_id)");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn join_with_alias() {
    let result = extract_tables("SELECT * FROM users u JOIN orders AS o ON u.id = o.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn double_quoted_string_not_parsed() {
    let result = extract_tables(r#"SELECT "FROM fake_table" FROM real_table"#);
    assert_eq!(result, vec![unqualified_table("real_table")]);
}

#[test]
fn escaped_quote_in_string() {
    let result = extract_tables(r"SELECT * FROM users WHERE name = 'O\'Brien'");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn subquery_in_join_position() {
    let result = extract_tables(
        "SELECT * FROM users JOIN (SELECT * FROM sub_table) AS sub ON users.id = sub.user_id",
    );
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn parenthesized_non_subquery_in_join() {
    let result = extract_tables(
        "SELECT * FROM users JOIN (orders INNER JOIN products ON orders.product_id = products.id) ON users.id = orders.user_id",
    );
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn parenthesized_non_subquery_in_from() {
    let result = extract_tables(
        "SELECT * FROM (orders JOIN products ON orders.product_id = products.id) AS combined",
    );
    assert!(result.is_empty());
}

#[test]
fn parenthesized_non_subquery_in_from_with_comma() {
    let result = extract_tables(
        "SELECT * FROM (orders JOIN products ON orders.product_id = products.id) AS combined, users",
    );
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn subquery_in_from_followed_by_comma() {
    let result =
        extract_tables("SELECT * FROM (SELECT id FROM inner_t) AS sub, real_table, another_table");
    assert_eq!(
        result,
        vec![
            unqualified_table("real_table"),
            unqualified_table("another_table")
        ]
    );
}

#[test]
fn schema_qualified_dot_no_table_name() {
    let result = extract_tables("SELECT * FROM mydb.");
    assert_eq!(result, vec![unqualified_table("mydb")]);
}

#[test]
fn backtick_with_escaped_backtick() {
    let result = extract_tables("SELECT * FROM `my``table`");
    assert_eq!(result, vec![unqualified_table("my`table")]);
}

#[test]
fn from_at_end_of_string() {
    let result = extract_tables("SELECT * FROM ");
    assert_eq!(result, vec![]);
}

#[test]
fn from_followed_by_number() {
    let result = extract_tables("SELECT * FROM 123");
    assert_eq!(result, vec![]);
}

#[test]
fn natural_left_outer_join() {
    let result = extract_tables("SELECT * FROM users NATURAL LEFT OUTER JOIN orders");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn right_outer_join() {
    let result =
        extract_tables("SELECT * FROM users RIGHT OUTER JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn backtick_at_top_level_scanning() {
    let result = extract_tables("SELECT `col1`, `col2` FROM `my_table`");
    assert_eq!(result, vec![unqualified_table("my_table")]);
}

#[test]
fn table_name_with_dollar_sign() {
    let result = extract_tables("SELECT * FROM my$table");
    assert_eq!(result, vec![unqualified_table("my$table")]);
}

#[test]
fn parenthesized_subquery_in_select_list() {
    let result = extract_tables("SELECT (SELECT 1 FROM inner_t) AS val FROM outer_t");
    assert_eq!(result, vec![unqualified_table("outer_t")]);
}

#[test]
fn window_keyword_stops_parsing() {
    let result =
        extract_tables("SELECT *, ROW_NUMBER() OVER w FROM users WINDOW w AS (ORDER BY id)");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn into_keyword_stops_parsing() {
    let result = extract_tables("SELECT * FROM users INTO OUTFILE '/tmp/out.csv'");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn procedure_keyword_stops_parsing() {
    let result = extract_tables("SELECT * FROM users PROCEDURE ANALYSE()");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn except_keyword_stops_parsing() {
    let result = extract_tables("SELECT * FROM users EXCEPT SELECT * FROM admins");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn intersect_keyword_stops_parsing() {
    let result = extract_tables("SELECT * FROM users INTERSECT SELECT * FROM admins");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn from_in_string_position() {
    let result = extract_tables("SELECT `from` FROM `table`");
    assert_eq!(result, vec![unqualified_table("table")]);
}

#[test]
fn from_with_join_keyword_stops_table_list() {
    let result =
        extract_tables("SELECT * FROM users INNER JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn implicit_alias_is_keyword() {
    let result = extract_tables("SELECT * FROM users WHERE id = 1");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn implicit_alias_with_backtick() {
    let result = extract_tables("SELECT * FROM users `u` JOIN orders ON users.id = orders.user_id");
    assert_eq!(
        result,
        vec![unqualified_table("users"), unqualified_table("orders")]
    );
}

#[test]
fn unterminated_backtick_identifier() {
    let result = extract_tables("SELECT * FROM `unterminated");
    assert_eq!(result, vec![unqualified_table("unterminated")]);
}

#[test]
fn empty_backtick_identifier() {
    let result = extract_tables("SELECT * FROM ``");
    assert_eq!(result, vec![]);
}

#[test]
fn nested_parentheses_in_where_subquery() {
    let result = extract_tables(
        "SELECT * FROM users WHERE id IN (SELECT user_id FROM (SELECT * FROM orders) AS sub)",
    );
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn multiple_natural_join_variants() {
    let result = extract_tables("SELECT * FROM a NATURAL RIGHT JOIN b");
    assert_eq!(result, vec![unqualified_table("a"), unqualified_table("b")]);
}

#[test]
fn join_on_with_complex_condition() {
    let result = extract_tables(
        "SELECT * FROM a JOIN b ON (a.id = b.a_id AND b.status IN (SELECT status FROM statuses))",
    );
    assert_eq!(result, vec![unqualified_table("a"), unqualified_table("b")]);
}

#[test]
fn backtick_in_schema_skip_at_top_level() {
    let result = extract_tables("SELECT `a`.`col`, `b`.`col` FROM a JOIN b ON a.id = b.id");
    assert_eq!(result, vec![unqualified_table("a"), unqualified_table("b")]);
}

#[test]
fn string_with_escaped_content_in_where() {
    let result = extract_tables(r"SELECT * FROM users WHERE name = 'it''s a test'");
    assert_eq!(result, vec![unqualified_table("users")]);
}

#[test]
fn natural_keyword_not_followed_by_join() {
    let result = extract_tables("SELECT * FROM natural_table");
    assert_eq!(result, vec![unqualified_table("natural_table")]);
}

#[test]
fn inner_keyword_not_followed_by_join() {
    let result = extract_tables("SELECT * FROM inner_table");
    assert_eq!(result, vec![unqualified_table("inner_table")]);
}

#[test]
fn left_keyword_not_followed_by_join() {
    let result = extract_tables("SELECT * FROM left_table");
    assert_eq!(result, vec![unqualified_table("left_table")]);
}

#[test]
fn cross_keyword_not_followed_by_join() {
    let result = extract_tables("SELECT * FROM cross_table");
    assert_eq!(result, vec![unqualified_table("cross_table")]);
}

#[test]
fn right_keyword_not_followed_by_join() {
    let result = extract_tables("SELECT * FROM right_table");
    assert_eq!(result, vec![unqualified_table("right_table")]);
}

#[test]
fn unterminated_string_in_select() {
    let result = extract_tables("SELECT 'unterminated FROM fake");
    assert_eq!(result, vec![]);
}

#[test]
fn table_reference_serde_roundtrip() {
    let reference = qualified_table("mydb", "users");
    let json = serde_json::to_string(&reference).expect("should serialize");
    assert!(json.contains("\"table\":\"users\""));
    assert!(json.contains("\"database\":\"mydb\""));

    let deserialized: TableReference = serde_json::from_str(&json).expect("should deserialize");
    assert_eq!(deserialized, reference);
}

#[test]
fn table_reference_serde_null_database() {
    let reference = unqualified_table("users");
    let json = serde_json::to_string(&reference).expect("should serialize");
    assert!(json.contains("\"database\":null"));

    let deserialized: TableReference = serde_json::from_str(&json).expect("should deserialize");
    assert_eq!(deserialized, reference);
}

#[test]
fn table_reference_clone() {
    let reference = qualified_table("mydb", "users");
    let cloned = reference.clone();
    assert_eq!(cloned, reference);
}

#[test]
fn table_reference_debug() {
    let reference = unqualified_table("users");
    let debug_text = format!("{reference:?}");
    assert!(debug_text.contains("users"));
}
