CREATE TABLE `account_role_migrations` (
	`change_key` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`user_name` text NOT NULL,
	`previous_role` text NOT NULL,
	`new_role` text NOT NULL,
	`applied_at` integer
);
