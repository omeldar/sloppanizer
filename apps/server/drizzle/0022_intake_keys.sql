CREATE TABLE `intake_keys` (
	`id` integer PRIMARY KEY NOT NULL,
	`account_id` integer NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`prefix` text NOT NULL,
	`key_hash` text NOT NULL,
	`source` text NOT NULL,
	`allowed_origins` text DEFAULT '[]' NOT NULL,
	`limit_per_hour` integer DEFAULT 30 NOT NULL,
	`created_at` text NOT NULL,
	`last_used_at` text,
	`use_count` integer DEFAULT 0 NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`,`project_id`) REFERENCES `projects`(`account_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `intake_keys_key_hash_unique` ON `intake_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `intake_keys_account_idx` ON `intake_keys` (`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `intake_keys_account_id_unique` ON `intake_keys` (`account_id`,`id`);