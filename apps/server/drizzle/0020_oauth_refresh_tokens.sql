CREATE TABLE `oauth_refresh_tokens` (
	`hash` text PRIMARY KEY NOT NULL,
	`grant_id` integer NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`grant_id`) REFERENCES `oauth_grants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oauth_refresh_tokens_grant_idx` ON `oauth_refresh_tokens` (`grant_id`);--> statement-breakpoint
-- The refresh token each live grant holds today keeps working: it moves here unused.
INSERT INTO `oauth_refresh_tokens` (`hash`, `grant_id`, `created_at`, `used_at`)
	SELECT `refresh_hash`, `id`, coalesce(`refreshed_at`, `created_at`), NULL FROM `oauth_grants`
	WHERE `revoked_at` IS NULL;--> statement-breakpoint
DROP INDEX `oauth_grants_refresh_hash_unique`;--> statement-breakpoint
ALTER TABLE `oauth_grants` DROP COLUMN `refresh_hash`;