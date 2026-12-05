CREATE TABLE `sync_accounts` (
	`account_id` text PRIMARY KEY NOT NULL,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`history_cleared_at` integer,
	`history_cleared_seq` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sync_images` (
	`account_id` text NOT NULL,
	`seq` integer NOT NULL,
	`effective_at` integer NOT NULL,
	`change_id` text NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	`image_id` text NOT NULL,
	`frame_width` real,
	`frame_height` real,
	`title` text,
	`live_polygons` integer DEFAULT 0 NOT NULL,
	`polygons_cleared_at` integer,
	`polygons_cleared_seq` integer,
	PRIMARY KEY(`account_id`, `image_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sync_images_seq_idx` ON `sync_images` (`account_id`,`seq`);--> statement-breakpoint
CREATE INDEX `sync_images_live_polygons_idx` ON `sync_images` (`account_id`,`live_polygons`);--> statement-breakpoint
CREATE TABLE `sync_phrases` (
	`account_id` text NOT NULL,
	`seq` integer NOT NULL,
	`effective_at` integer NOT NULL,
	`change_id` text NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	`phrase` text NOT NULL,
	`first_used_at` real,
	`last_used_at` real,
	`use_count` real,
	`open_count` real,
	`last_match_count` real,
	PRIMARY KEY(`account_id`, `phrase`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sync_phrases_seq_idx` ON `sync_phrases` (`account_id`,`seq`);--> statement-breakpoint
CREATE TABLE `sync_polygons` (
	`account_id` text NOT NULL,
	`seq` integer NOT NULL,
	`effective_at` integer NOT NULL,
	`change_id` text NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	`polygon_id` text NOT NULL,
	`image_id` text NOT NULL,
	`vertices` text,
	`rotation` real,
	`color_index` integer,
	`order` integer,
	`created_at` real,
	`changed_at` real,
	PRIMARY KEY(`account_id`, `polygon_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sync_polygons_seq_idx` ON `sync_polygons` (`account_id`,`seq`);--> statement-breakpoint
CREATE INDEX `sync_polygons_image_idx` ON `sync_polygons` (`account_id`,`image_id`,`removed`);--> statement-breakpoint
CREATE TABLE `sync_receipts` (
	`account_id` text NOT NULL,
	`change_id` text NOT NULL,
	`outcome` text NOT NULL,
	`kind` text,
	`key` text,
	`applied_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `change_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sync_receipts_applied_at_idx` ON `sync_receipts` (`applied_at`);