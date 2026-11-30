CREATE TABLE `feedback_reports` (
	`account_id` integer NOT NULL,
	`todo_id` integer NOT NULL,
	`reporter_id` integer NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`page` text,
	`created_at` text NOT NULL,
	PRIMARY KEY(`account_id`, `todo_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`,`todo_id`) REFERENCES `todos`(`account_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `feedback_reports_reporter_idx` ON `feedback_reports` (`reporter_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recipient_id` integer NOT NULL,
	`todo_account_id` integer NOT NULL,
	`todo_id` integer NOT NULL,
	`kind` text NOT NULL,
	`actor` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`read_at` text,
	FOREIGN KEY (`recipient_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`todo_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`todo_account_id`,`todo_id`) REFERENCES `todos`(`account_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notifications_kind_check" CHECK("__new_notifications"."kind" IN ('assigned','mentioned','commented','action_needed','report_done'))
);
--> statement-breakpoint
INSERT INTO `__new_notifications`("id", "recipient_id", "todo_account_id", "todo_id", "kind", "actor", "excerpt", "created_at", "read_at") SELECT "id", "recipient_id", "todo_account_id", "todo_id", "kind", "actor", "excerpt", "created_at", "read_at" FROM `notifications`;--> statement-breakpoint
DROP TABLE `notifications`;--> statement-breakpoint
ALTER TABLE `__new_notifications` RENAME TO `notifications`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `notifications_recipient_idx` ON `notifications` (`recipient_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_todo_idx` ON `notifications` (`todo_account_id`,`todo_id`);--> statement-breakpoint
-- Reports sent before this migration: link each to its sender through the requester person the form
-- set (a person that is a user), checked against the "(@username)" the form wrote under it. The text
-- above the form's "---" line is what the user wrote; the page is not recovered.
INSERT INTO `feedback_reports` (`account_id`, `todo_id`, `reporter_id`, `kind`, `title`, `description`, `page`, `created_at`)
	SELECT t.`account_id`, t.`id`, min(a.`id`),
		CASE WHEN EXISTS (
			SELECT 1 FROM `todo_labels` tl JOIN `labels` l ON l.`account_id` = tl.`account_id` AND l.`id` = tl.`label_id`
			WHERE tl.`account_id` = t.`account_id` AND tl.`todo_id` = t.`id` AND lower(l.`name`) = 'type::feature'
		) THEN 'feature' ELSE 'bug' END,
		t.`title`,
		CASE WHEN instr(char(10) || t.`description_md`, char(10) || '---' || char(10) || 'Sent by ') > 0
			THEN rtrim(substr(t.`description_md`, 1, instr(char(10) || t.`description_md`, char(10) || '---' || char(10) || 'Sent by ') - 1), char(10) || char(13) || ' ')
			ELSE '' END,
		NULL,
		t.`created_at`
	FROM `todos` t
	JOIN `spaces` s ON s.`account_id` = t.`account_id` AND s.`system_key` = 'feedback'
	JOIN `todo_people` tp ON tp.`account_id` = t.`account_id` AND tp.`todo_id` = t.`id` AND tp.`role` = 'requester'
	JOIN `people` p ON p.`account_id` = tp.`account_id` AND p.`id` = tp.`person_id` AND p.`username` <> ''
	JOIN `accounts` a ON a.`username` = p.`username` AND a.`kind` = 'user'
	WHERE instr(t.`description_md`, char(10) || 'Sent by ') + instr(t.`description_md`, '---' || char(10) || 'Sent by ') > 0
		AND instr(t.`description_md`, '(@' || a.`username` || ')') > 0
	GROUP BY t.`account_id`, t.`id`;
